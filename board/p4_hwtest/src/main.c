// Hardware self-test for the Wireless-Tag WT9932P4-TINY (ESP32-P4).
//
// Runs once at boot with NOTHING connected to the headers, then prints the stored report every
// five seconds on the USB Serial/JTAG port (J3). Press BOOT to run the tests again.
//
// What it checks, with no fixture: chip identity and revision, flash size and id, PSRAM size and
// a full write/read pass, on-chip LDO channel 4 (the supply of GPIO39..48 on this board), the
// internal temperature sensor, every reachable GPIO for stuck-high, stuck-low and bridges to
// another pin, the I2C pair shared by the two FPC connectors, the RGB LED and the BOOT button.
//
// What it cannot check: the MIPI DSI and CSI lanes, the high-speed USB port, the SD socket
// (not fitted), ADC accuracy, and anything that needs a meter.

#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <inttypes.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdkconfig.h"
#include "esp_chip_info.h"
#include "esp_system.h"
#include "esp_mac.h"
#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_psram.h"
#include "esp_rom_sys.h"
#include "esp_timer.h"
#include "esp_idf_version.h"
#include "esp_ldo_regulator.h"
#include "hal/efuse_hal.h"
#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/rmt_tx.h"
#include "driver/temperature_sensor.h"

#define PIN_LED      51   // WS2812 data
#define PIN_BOOT     35   // BOOT button, strap, internal weak pull-up
#define PIN_I2C_SDA  7
#define PIN_I2C_SCL  8
#define LDO_CHAN_IO5 4    // LDO_VO4 feeds VDD_IO_5 (GPIO39..48) per the board manual
#define LDO_IO5_MV   3300

// ---------------------------------------------------------------- report buffer
static char s_report[12 * 1024];
static size_t s_len;
static int s_pass, s_fail;
static int s_runs, s_failed_runs;
static char s_last_fail[2048];   // FAIL lines of the most recent failed run, kept across reruns

static void rep(const char *verdict, const char *name, const char *fmt, ...)
{
    if (!strcmp(verdict, "PASS")) s_pass++;
    if (!strcmp(verdict, "FAIL")) s_fail++;
    char line[256];
    int n = snprintf(line, sizeof line, "P4HW/1 %-4s %-12s ", verdict, name);
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line + n, sizeof line - n, fmt, ap);
    va_end(ap);
    printf("%s\n", line);
    size_t l = strlen(line);
    if (s_len + l + 2 < sizeof s_report) {
        memcpy(s_report + s_len, line, l);
        s_len += l;
        s_report[s_len++] = '\n';
        s_report[s_len] = 0;
    }
}

// ---------------------------------------------------------------- pin table
typedef enum {
    X_FREE,     // nothing on the net: must follow the internal pull-up and pull-down
    X_PULLUP,   // an external pull-up is allowed; must not be held low
    X_HIGH,     // an external pull-up is expected (I2C)
    X_INFO,     // reported only; never driven
} expect_t;

typedef struct { uint8_t gpio; expect_t expect; const char *where; } pin_t;

// Header positions are from the board manual. GPIO24/25 (USB Serial/JTAG, in use as the
// console) and GPIO51 (LED) are left out on purpose.
static const pin_t PINS[] = {
    {15, X_FREE, "J6-1"},  {14, X_FREE, "J6-2"},  {13, X_FREE, "J6-3"},  {12, X_FREE, "J6-4"},
    {11, X_FREE, "J6-5"},  {10, X_FREE, "J6-6"},  {9,  X_FREE, "J6-7"},  {6,  X_FREE, "J6-8"},
    {5,  X_FREE, "J6-9"},  {4,  X_FREE, "J6-10"}, {3,  X_FREE, "J6-11"}, {2,  X_FREE, "J6-12"},
    {54, X_FREE, "J6-13"}, {53, X_FREE, "J6-14"}, {52, X_FREE, "J6-15"}, {50, X_FREE, "J6-16"},
    {49, X_FREE, "J6-17"},
    // GPIO39..48: SD group on VDD_IO_5; the SD lines may carry pull-ups to LDO_VO4
    {48, X_PULLUP, "J6-18"}, {47, X_PULLUP, "J6-19"}, {46, X_PULLUP, "J6-20"}, {45, X_PULLUP, "J6-21"},
    {44, X_PULLUP, "J6-22"}, {43, X_PULLUP, "J6-23"}, {40, X_PULLUP, "J6-24"}, {41, X_PULLUP, "J6-25"},
    {42, X_PULLUP, "J6-26"},
    {16, X_FREE, "J7-1"},  {17, X_FREE, "J7-2"},  {18, X_FREE, "J7-3"},  {19, X_FREE, "J7-4"},
    {20, X_FREE, "J7-5"},  {21, X_FREE, "J7-6"},  {22, X_FREE, "J7-7"},  {23, X_FREE, "J7-8"},
    {39, X_PULLUP, "J7-10"},
    {38, X_FREE, "J7-11"}, {37, X_FREE, "J7-12"}, {36, X_FREE, "J7-13"}, {34, X_FREE, "J7-15"},
    {33, X_FREE, "J7-16"}, {32, X_FREE, "J7-17"},
    {26, X_INFO, "J7-18"}, {27, X_INFO, "J7-19"},   // full-speed USB PHY pads
    {28, X_FREE, "J7-20"}, {29, X_FREE, "J7-21"}, {30, X_FREE, "J7-22"}, {31, X_FREE, "J7-23"},
    {0,  X_INFO, "-"},     {1,  X_INFO, "CSI-5"},
    {PIN_I2C_SDA, X_HIGH, "FPC-SDA"}, {PIN_I2C_SCL, X_HIGH, "FPC-SCL"},
    {PIN_BOOT, X_PULLUP, "BOOT"},
};
#define NPINS (sizeof PINS / sizeof PINS[0])

static bool s_held_low[NPINS];

static void pin_input(int gpio, bool up, bool down)
{
    gpio_config_t c = {
        .pin_bit_mask = 1ULL << gpio,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = up ? GPIO_PULLUP_ENABLE : GPIO_PULLUP_DISABLE,
        .pull_down_en = down ? GPIO_PULLDOWN_ENABLE : GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    gpio_config(&c);
}

// ---------------------------------------------------------------- tests
static void test_identity(void)
{
    esp_chip_info_t ci;
    esp_chip_info(&ci);
    unsigned rev = efuse_hal_chip_revision();
    rep("INFO", "chip", "model=%d cores=%d revision=v%u.%u idf=%s built_for=%s cpu_mhz=%d reset_reason=%d",
        (int)ci.model, (int)ci.cores, rev / 100, rev % 100, esp_get_idf_version(),
#if CONFIG_ESP32P4_SELECTS_REV_LESS_V3
        "rev<3.0",
#else
        "rev>=3.0",
#endif
        CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ, (int)esp_reset_reason());

    uint8_t mac[6];
    esp_err_t e = esp_efuse_mac_get_default(mac);
    if (e == ESP_OK) {
        rep("INFO", "mac", "base=%02x:%02x:%02x:%02x:%02x:%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    } else {
        rep("INFO", "mac", "not available (%s)", esp_err_to_name(e));
    }
}

static void test_flash(void)
{
    uint32_t size = 0, id = 0;
    esp_err_t e1 = esp_flash_get_size(NULL, &size);
    esp_err_t e2 = esp_flash_read_id(NULL, &id);
    bool ok = e1 == ESP_OK && e2 == ESP_OK && size == 16u * 1024 * 1024;
    rep(ok ? "PASS" : "FAIL", "flash", "size_bytes=%" PRIu32 " expected=16777216 jedec_id=0x%06" PRIx32 " (%s/%s)",
        size, id, esp_err_to_name(e1), esp_err_to_name(e2));
}

static uint32_t xs(uint32_t x) { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return x; }

static void test_psram(void)
{
    if (!esp_psram_is_initialized()) {
        rep("FAIL", "psram", "not initialised");
        return;
    }
    size_t size = esp_psram_get_size();
    rep(size == 32u * 1024 * 1024 ? "PASS" : "FAIL", "psram_size", "bytes=%u expected=33554432", (unsigned)size);

    // Take every 1 MB block the heap will give, fill all of them, then verify all of them, so
    // that an address line fault that aliases two blocks is caught.
    enum { BLK = 1024 * 1024, MAXB = 64 };
    static uint32_t *blk[MAXB];
    int n = 0;
    while (n < MAXB && (blk[n] = heap_caps_malloc(BLK, MALLOC_CAP_SPIRAM)) != NULL) n++;
    int64_t t0 = esp_timer_get_time();
    for (int b = 0; b < n; b++) {
        uint32_t v = 0x9E3779B9u * (uint32_t)(b + 1);
        for (int i = 0; i < BLK / 4; i++) { v = xs(v); blk[b][i] = v; }
    }
    uint32_t bad = 0;
    int first_bad = -1;
    for (int b = 0; b < n; b++) {
        uint32_t v = 0x9E3779B9u * (uint32_t)(b + 1);
        for (int i = 0; i < BLK / 4; i++) {
            v = xs(v);
            if (blk[b][i] != v) { bad++; if (first_bad < 0) first_bad = b; }
        }
    }
    int ms = (int)((esp_timer_get_time() - t0) / 1000);
    for (int b = 0; b < n; b++) heap_caps_free(blk[b]);
    rep(bad == 0 && n >= 28 ? "PASS" : "FAIL", "psram_rw", "tested_mb=%d bad_words=%" PRIu32 " first_bad_block=%d ms=%d",
        n, bad, first_bad, ms);
}

static void test_ldo(void)
{
    static esp_ldo_channel_handle_t h;
    if (h) { rep("PASS", "ldo4", "already on at %d mV", LDO_IO5_MV); return; }
    esp_ldo_channel_config_t c = { .chan_id = LDO_CHAN_IO5, .voltage_mv = LDO_IO5_MV };
    esp_err_t e = esp_ldo_acquire_channel(&c, &h);
    rep(e == ESP_OK ? "PASS" : "FAIL", "ldo4", "acquire chan=%d mv=%d -> %s (output not measured; GPIO39..48 below depend on it)",
        LDO_CHAN_IO5, LDO_IO5_MV, esp_err_to_name(e));
    vTaskDelay(pdMS_TO_TICKS(20));
}

static void test_temperature(void)
{
    temperature_sensor_handle_t t = NULL;
    temperature_sensor_config_t c = TEMPERATURE_SENSOR_CONFIG_DEFAULT(10, 80);
    float deg = 0;
    esp_err_t e = temperature_sensor_install(&c, &t);
    if (e == ESP_OK) e = temperature_sensor_enable(t);
    if (e == ESP_OK) e = temperature_sensor_get_celsius(t, &deg);
    if (t) { temperature_sensor_disable(t); temperature_sensor_uninstall(t); }
    bool ok = e == ESP_OK && deg > 5 && deg < 90;
    rep(ok ? "PASS" : "FAIL", "die_temp", "celsius=%.1f (%s)", deg, esp_err_to_name(e));
}

// Each pin is read with the internal pull-up, then with the internal pull-down.
//   up=1 down=0  the pin follows the pulls: nothing else is driving it
//   up=1 down=1  something holds it high (external pull-up, or a short to a supply)
//   up=0 down=0  something holds it low (short to ground, or an unpowered IO domain)
static void test_gpio_pulls(void)
{
    int bad = 0;
    for (size_t i = 0; i < NPINS; i++) {
        int g = PINS[i].gpio;
        pin_input(g, true, false);
        esp_rom_delay_us(2000);
        int up = gpio_get_level(g);
        pin_input(g, false, true);
        esp_rom_delay_us(2000);
        int down = gpio_get_level(g);
        pin_input(g, true, false);

        const char *state = up && !down ? "free" : up && down ? "held_high" : !up && !down ? "held_low" : "inverted";
        // Left out of the bridge test: pins held low, report-only pins, and free pins that something
        // unexpected holds high (driving those low could be driving against a supply).
        s_held_low[i] = !up || PINS[i].expect == X_INFO || (PINS[i].expect == X_FREE && down);
        bool ok;
        switch (PINS[i].expect) {
        case X_FREE:   ok = up && !down; break;
        case X_PULLUP: ok = up; break;
        case X_HIGH:   ok = up && down; break;
        default:       ok = true; break;
        }
        if (g == PIN_BOOT && !up) {
            // A low BOOT line here is a finger on the button: the chip could not have booted this
            // firmware with the line stuck low. Seen on hardware as a false FAIL.
            rep("INFO", "gpio", "gpio=%d at=BOOT read low: button pressed during the test, ignored", g);
            continue;   // s_held_low stays set, so the bridge test skips the pin too
        }
        if (!ok) bad++;
        if (!ok || PINS[i].expect == X_INFO || (up && down)) {
            rep(ok ? "INFO" : "FAIL", "gpio", "gpio=%d at=%s up=%d down=%d state=%s", g, PINS[i].where, up, down, state);
        }
    }
    rep(bad ? "FAIL" : "PASS", "gpio_pulls", "pins=%u unexpected=%d", (unsigned)NPINS, bad);
}

// Walking zero: with every pin pulled up, drive one low and see whether any other follows.
static void test_gpio_bridges(void)
{
    int bridges = 0;
    for (size_t i = 0; i < NPINS; i++) pin_input(PINS[i].gpio, true, false);
    esp_rom_delay_us(2000);
    for (size_t i = 0; i < NPINS; i++) {
        if (s_held_low[i]) continue;
        int g = PINS[i].gpio;
        gpio_set_level(g, 0);
        gpio_set_direction(g, GPIO_MODE_INPUT_OUTPUT);
        gpio_set_level(g, 0);
        esp_rom_delay_us(2000);
        bool self_ok = gpio_get_level(g) == 0;
        for (size_t j = 0; j < NPINS; j++) {
            if (j == i || s_held_low[j]) continue;
            if (gpio_get_level(PINS[j].gpio) == 0) {
                if (j > i) {   // report each pair once
                    bridges++;
                    rep("FAIL", "bridge", "gpio=%d (%s) pulls gpio=%d (%s) low", g, PINS[i].where, PINS[j].gpio, PINS[j].where);
                }
            }
        }
        if (!self_ok) {
            bridges++;
            rep("FAIL", "drive_low", "gpio=%d (%s) cannot be driven low", g, PINS[i].where);
        }
        pin_input(g, true, false);
        esp_rom_delay_us(500);
    }
    rep(bridges ? "FAIL" : "PASS", "gpio_bridges", "faults=%d", bridges);
}

static void test_i2c(void)
{
    i2c_master_bus_handle_t bus = NULL;
    i2c_master_bus_config_t c = {
        .i2c_port = -1,
        .sda_io_num = PIN_I2C_SDA,
        .scl_io_num = PIN_I2C_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    esp_err_t e = i2c_new_master_bus(&c, &bus);
    if (e != ESP_OK) {
        rep("FAIL", "i2c", "bus init: %s", esp_err_to_name(e));
        return;
    }
    char found[128] = "";
    int n = 0;
    for (int a = 0x08; a < 0x78; a++) {
        if (i2c_master_probe(bus, a, 20) == ESP_OK) {
            n++;
            size_t l = strlen(found);
            if (l + 6 < sizeof found) snprintf(found + l, sizeof found - l, " 0x%02x", a);
        }
    }
    i2c_del_master_bus(bus);
    rep("INFO", "i2c", "sda=%d scl=%d devices=%d%s (0 is normal with no display or camera attached)",
        PIN_I2C_SDA, PIN_I2C_SCL, n, found);
}

// ---------------------------------------------------------------- RGB LED (WS2812, GRB)
static rmt_channel_handle_t s_led_ch;
static rmt_encoder_handle_t s_led_enc;

static esp_err_t led_init(void)
{
    if (s_led_ch) return ESP_OK;
    rmt_tx_channel_config_t c = {
        .gpio_num = PIN_LED,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = 10 * 1000 * 1000,   // 0.1 us per tick
        .mem_block_symbols = 64,
        .trans_queue_depth = 1,
    };
    esp_err_t e = rmt_new_tx_channel(&c, &s_led_ch);
    if (e != ESP_OK) return e;
    rmt_bytes_encoder_config_t b = {
        .bit0 = { .level0 = 1, .duration0 = 3, .level1 = 0, .duration1 = 9 },
        .bit1 = { .level0 = 1, .duration0 = 9, .level1 = 0, .duration1 = 3 },
        .flags.msb_first = 1,
    };
    e = rmt_new_bytes_encoder(&b, &s_led_enc);
    if (e == ESP_OK) e = rmt_enable(s_led_ch);
    if (e != ESP_OK) {   // leave nothing half-made for the next call to find
        if (s_led_enc) { rmt_del_encoder(s_led_enc); s_led_enc = NULL; }
        rmt_del_channel(s_led_ch); s_led_ch = NULL;
    }
    return e;
}

static void led_set(uint8_t r, uint8_t g, uint8_t b)
{
    if (!s_led_ch) return;
    uint8_t grb[3] = { g, r, b };
    rmt_transmit_config_t t = { .loop_count = 0 };
    if (rmt_transmit(s_led_ch, s_led_enc, grb, sizeof grb, &t) == ESP_OK) {
        rmt_tx_wait_all_done(s_led_ch, 100);
    }
    esp_rom_delay_us(300);   // latch
}

static void test_led(void)
{
    esp_err_t e = led_init();
    if (e != ESP_OK) {
        rep("FAIL", "led", "rmt init: %s", esp_err_to_name(e));
        return;
    }
    const uint8_t seq[][3] = { {24, 0, 0}, {0, 24, 0}, {0, 0, 24}, {16, 16, 16}, {0, 0, 0} };
    for (size_t i = 0; i < sizeof seq / sizeof seq[0]; i++) {
        led_set(seq[i][0], seq[i][1], seq[i][2]);
        vTaskDelay(pdMS_TO_TICKS(400));
    }
    rep("INFO", "led", "gpio=%d sent red, green, blue, white, off: confirm by eye", PIN_LED);
}

static void run_all(void)
{
    s_len = 0;
    s_report[0] = 0;
    s_pass = s_fail = 0;
    printf("\nP4HW/1 BEGIN board=WT9932P4-TINY\n");
    test_identity();
    test_flash();
    test_psram();
    test_temperature();
    test_ldo();
    test_gpio_pulls();
    test_gpio_bridges();
    test_i2c();
    test_led();
    s_runs++;
    if (s_fail) {
        // keep the failing lines: a later clean run would otherwise erase the evidence
        s_failed_runs++;
        size_t n = (size_t)snprintf(s_last_fail, sizeof s_last_fail, "P4HW/1 INFO last_failed_run run=%d\n", s_runs);
        for (const char *l = s_report; *l && n < sizeof s_last_fail - 1; ) {
            const char *e = strchr(l, '\n');
            size_t len = e ? (size_t)(e - l) + 1 : strlen(l);
            if (!strncmp(l, "P4HW/1 FAIL", 11) && n + len < sizeof s_last_fail) {
                memcpy(s_last_fail + n, l, len);
                n += len;
                s_last_fail[n] = 0;
            }
            l += len;
        }
    }
    rep("INFO", "summary", "pass=%d fail=%d result=%s runs=%d failed_runs=%d", s_pass, s_fail,
        s_fail ? "FAIL" : "PASS", s_runs, s_failed_runs);
}

// Probe mode, always on between runs: every table pin is an input with its pull-up, and a pin that
// is pulled to ground (a jumper to GND, best through about 1 kOhm) is reported once. Touching the
// header positions in order shows which GPIO is really at each position.
static bool s_probe_low[NPINS];
static uint8_t s_probe_cnt[NPINS];
static int s_probe_seq;
static uint8_t s_probe_hist[96];   // GPIO numbers in the order they were probed, kept until reset

static void probe_arm(void)
{
    for (size_t i = 0; i < NPINS; i++) {
        if (PINS[i].gpio != PIN_BOOT) pin_input(PINS[i].gpio, true, false);
        s_probe_low[i] = false;
        s_probe_cnt[i] = 0;
    }
}

static bool probe_poll(void)
{
    bool hit = false;
    for (size_t i = 0; i < NPINS; i++) {
        int g = PINS[i].gpio;
        if (g == PIN_BOOT) continue;
        if (gpio_get_level(g) == 0) {
            if (s_probe_cnt[i] < 2) s_probe_cnt[i]++;
            if (s_probe_cnt[i] == 2 && !s_probe_low[i]) {   // low on two polls, 50 ms apart
                s_probe_low[i] = true;
                hit = true;
                if (s_probe_seq < (int)sizeof s_probe_hist) s_probe_hist[s_probe_seq] = (uint8_t)g;
                printf("P4HW/1 PROBE n=%d gpio=%d table_says=%s\n", ++s_probe_seq, g, PINS[i].where);
            }
        } else {
            s_probe_cnt[i] = 0;
            s_probe_low[i] = false;
        }
    }
    return hit;
}

void app_main(void)
{
    vTaskDelay(pdMS_TO_TICKS(1500));   // let the USB host open the port
    run_all();
    probe_arm();

    pin_input(PIN_BOOT, true, false);
    int ticks = 0;
    int led_hold = 0;
    bool was_down = false;
    for (;;) {
        bool down = gpio_get_level(PIN_BOOT) == 0;
        if (down && !was_down) {
            printf("P4HW/1 INFO boot_button pressed: running the tests again\n");
            led_set(16, 0, 16);
            while (gpio_get_level(PIN_BOOT) == 0) vTaskDelay(pdMS_TO_TICKS(20));
            run_all();
            probe_arm();
            pin_input(PIN_BOOT, true, false);
            ticks = 0;
        }
        was_down = down;
        if (probe_poll()) {
            led_set(0, 0, 40);   // blue flash acknowledges a probed pin
            led_hold = 4;
        } else if (led_hold && --led_hold == 0) {
            led_set(s_fail ? 24 : 0, s_fail ? 0 : 24, 0);
        }
        if (++ticks >= 100) {   // every 5 s
            ticks = 0;
            printf("\nP4HW/1 REPORT uptime_s=%d (press BOOT to rerun)\n%s", (int)(esp_timer_get_time() / 1000000), s_report);
            if (s_failed_runs) printf("%s", s_last_fail);
            if (s_probe_seq) {   // the host need not be listening while pins are probed
                printf("P4HW/1 INFO probe_history n=%d gpios=", s_probe_seq);
                for (int i = 0; i < s_probe_seq && i < (int)sizeof s_probe_hist; i++) printf("%s%d", i ? "," : "", s_probe_hist[i]);
                printf("\n");
            }
            // steady green or red shows the verdict without a terminal
            led_set(s_fail ? 24 : 0, s_fail ? 0 : 24, 0);
        }
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}
