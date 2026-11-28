// Debug firmware: why does temperatureRead() reset this ESP32-S2 board?
//
// The S2 low-level read (hal/temperature_sensor_ll.h) sets tsens_dump_out and
// then waits for tsens_ready in a loop with no timeout, inside a critical
// section. If "ready" never comes, the interrupt watchdog resets the chip.
// This firmware does the same read by hand with a timeout, in several
// contexts, one context per boot, and keeps a log in RTC memory so a reset in
// the middle of a context is recorded instead of losing everything.
//
// Output: the whole log on the USB CDC port every 5 s once all phases are done.
// BOOT (GPIO0) starts over.
#include <Arduino.h>
#include <SPI.h>
#include <WiFi.h>
#include <stdarg.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
#include <esp_system.h>
#include <esp_chip_info.h>
#include <rom/rtc.h>
#include <driver/temperature_sensor.h>
#include <soc/sens_struct.h>
#include <soc/sens_reg.h>
#include <soc/rtc_cntl_reg.h>
#include <soc/rtc_cntl_struct.h>

static const int PIN_BOOT = 0, TFT_BL = 33, TFT_CS = 34, TFT_MOSI = 35, TFT_SCK = 36, TFT_DC = 37, TFT_RST = 38;
static SPIClass tftSPI(FSPI);
static Adafruit_ST7789 tft(&tftSPI, TFT_CS, TFT_DC, TFT_RST);

#define MAGIC 0x54454d51u
#define LOGSZ 7000
struct State { uint32_t magic; int phase; int inProgress; char step[24]; int len; char log[LOGSZ]; };
static RTC_NOINIT_ATTR State st;

enum { P_FRESH, P_LEDC, P_TFT, P_DELAY, P_WIFI, P_ORIGINAL, P_LED39, P_CHIPMODEL, P_FLASHSIZE, P_TFTTEXT, P_PREAMBLE,
       P_ARDUINO_FRESH, P_ARDUINO_ORIGINAL, P_ARDUINO_PREAMBLE, P_DONE };
static const char *phaseName[] = {"fresh", "after_ledc", "after_tft_init", "after_6s_delay", "wifi_on",
                                  "original_sequence", "led39_output", "after_getChipModel", "after_getFlashChipSize",
                                  "after_tft_text", "selftest_preamble", "arduino_call_fresh", "arduino_call_original",
                                  "arduino_call_preamble", "done"};

static void logf(const char *fmt, ...) {
  char b[220];
  va_list ap; va_start(ap, fmt); int n = vsnprintf(b, sizeof b, fmt, ap); va_end(ap);
  if (n > (int)sizeof b - 1) n = sizeof b - 1;
  if (st.len + n + 2 < LOGSZ) { memcpy(st.log + st.len, b, n); st.len += n; st.log[st.len++] = '\n'; st.log[st.len] = 0; }
  Serial.println(b);
}
static void step(const char *s) { strlcpy(st.step, s, sizeof st.step); }

static void regs(const char *when) {
  logf("TDBG reg %s tctrl=%08x tctrl2=%08x rtc_clk_conf=%08x rtc_ana_conf=%08x sar_power=%08x", when,
       (unsigned)SENS.sar_tctrl.val, (unsigned)SENS.sar_tctrl2.val, (unsigned)REG_READ(RTC_CNTL_CLK_CONF_REG),
       (unsigned)REG_READ(RTC_CNTL_ANA_CONF_REG), (unsigned)REG_READ(SENS_SAR_POWER_XPD_SAR_REG));
}

// The driver's read, with a timeout and outside any critical section.
static bool manualRead(uint32_t timeoutUs, uint32_t *raw, uint32_t *tookUs) {
  SENS.sar_tctrl.tsens_dump_out = 1;
  uint32_t t0 = micros();
  while (!SENS.sar_tctrl.tsens_ready) {
    if (micros() - t0 > timeoutUs) { SENS.sar_tctrl.tsens_dump_out = 0; *tookUs = micros() - t0; return false; }
  }
  *tookUs = micros() - t0;
  SENS.sar_tctrl.tsens_dump_out = 0;
  *raw = SENS.sar_tctrl.tsens_out;
  return true;
}

static bool tryRead(const char *label) {
  uint32_t raw = 0, us = 0;
  bool ok = manualRead(200000, &raw, &us);
  logf("TDBG read %s ready=%d us=%u raw=%u", label, ok, (unsigned)us, (unsigned)raw);
  return ok;
}

static void probe() {
  regs("before_install");
  step("idf_install");
  temperature_sensor_handle_t h = NULL;
  temperature_sensor_config_t cfg = TEMPERATURE_SENSOR_CONFIG_DEFAULT(10, 50);
  esp_err_t e1 = temperature_sensor_install(&cfg, &h);
  step("idf_enable");
  esp_err_t e2 = e1 == ESP_OK ? temperature_sensor_enable(h) : ESP_FAIL;
  logf("TDBG idf install=%d enable=%d", (int)e1, (int)e2);
  regs("after_enable");
  step("manual_read");
  bool ok = tryRead("manual_first");
  if (!ok) {
    step("remedy_wait");
    delay(100);
    ok = tryRead("after_100ms_wait");
  }
  if (!ok) {
    step("remedy_clk8m");                     // power the 8 MHz RC oscillator and its digital gate
    CLEAR_PERI_REG_MASK(RTC_CNTL_CLK_CONF_REG, RTC_CNTL_ENB_CK8M);
    SET_PERI_REG_MASK(RTC_CNTL_CLK_CONF_REG, RTC_CNTL_DIG_CLK8M_EN);
    delay(5);
    regs("after_clk8m");
    ok = tryRead("after_clk8m_on");
  }
  if (!ok) {
    step("remedy_reset");                     // reset pulse, then power the sensor again
    SENS.sar_tctrl2.tsens_reset = 1; SENS.sar_tctrl2.tsens_reset = 0;
    SENS.sar_tctrl2.tsens_clkgate_en = 1;
    SENS.sar_tctrl.tsens_power_up_force = 1; SENS.sar_tctrl2.tsens_xpd_force = 1; SENS.sar_tctrl.tsens_power_up = 1;
    delay(5);
    regs("after_reset");
    ok = tryRead("after_reset_pulse");
  }
  if (ok) {
    tryRead("manual_second");
    step("idf_get_celsius");                  // the call that can hang; only made once a manual read worked
    float c = NAN;
    esp_err_t e3 = h ? temperature_sensor_get_celsius(h, &c) : ESP_FAIL;
    logf("TDBG idf get_celsius=%d temp_c=%.1f", (int)e3, c);
  } else {
    logf("TDBG verdict no_ready_in_this_context: the driver's unbounded wait would hang here");
  }
  step("idf_uninstall");
  if (h) { temperature_sensor_disable(h); temperature_sensor_uninstall(h); }
}

static void originalSequence() {              // what the self-test did before its first temperatureRead()
  ledcAttach(TFT_BL, 4000, 8);
  ledcWrite(TFT_BL, 255);
  tftSPI.begin(TFT_SCK, -1, TFT_MOSI, TFT_CS);
  tft.init(135, 240);
  tft.setRotation(1);
  delay(1500);
  for (int i = 0; i < 4; i++) { tft.fillScreen(i & 1 ? ST77XX_BLUE : ST77XX_RED); delay(600); }
  for (int d = 0; d <= 255; d += 5) { ledcWrite(TFT_BL, d); delay(8); }
  delay(600);
}

static void tftText() {
  tftSPI.begin(TFT_SCK, -1, TFT_MOSI, TFT_CS);
  tft.init(135, 240);
  tft.setRotation(1);
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK);
  tft.setCursor(0, 0);
  tft.print(String("run #1 S2 dongle self-test"));
}

static void preamble() {                      // everything the self-test ran before its temperatureRead()
  pinMode(39, OUTPUT);
  originalSequence();
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextSize(1);
  String line = String("S2TEST/1 INFO run n=1 uptime_ms=") + millis();
  Serial.println(line);
  tft.setTextColor(ST77XX_WHITE, ST77XX_BLACK);
  tft.setCursor(0, 0);
  tft.print(line);
  esp_chip_info_t ci;
  esp_chip_info(&ci);
  uint32_t flash = ESP.getFlashChipSize();
  const char *m = ESP.getChipModel();
  logf("TDBG preamble model=%s rev=%d flash=%u", m, (int)ci.revision, (unsigned)flash);
}

static void nextBoot() {
  st.inProgress = 0;
  st.phase++;
  Serial.flush();
  delay(200);
  ESP.restart();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  if (st.magic != MAGIC) { memset(&st, 0, sizeof st); st.magic = MAGIC; }
  delay(1500);                                // let the host open the CDC port
  int rr = (int)esp_reset_reason(), rom = (int)rtc_get_reset_reason(0);
  if (st.inProgress) {
    logf("TDBG RESET phase=%s at_step=%s reset_reason=%d rom_reason=%d", phaseName[st.phase], st.step, rr, rom);
    st.inProgress = 0;
    st.phase++;
  }
  if (st.phase >= P_DONE) return;

  logf("TDBG phase=%s reset_reason=%d rom_reason=%d", phaseName[st.phase], rr, rom);
  regs("at_boot");
  st.inProgress = 1;
  step("precondition");
  switch (st.phase) {
    case P_FRESH: break;
    case P_LEDC: ledcAttach(TFT_BL, 4000, 8); ledcWrite(TFT_BL, 128); break;
    case P_TFT: tftSPI.begin(TFT_SCK, -1, TFT_MOSI, TFT_CS); tft.init(135, 240); tft.fillScreen(ST77XX_BLUE); break;
    case P_DELAY: delay(6000); break;
    case P_WIFI: WiFi.mode(WIFI_STA); delay(500); break;
    case P_ORIGINAL: originalSequence(); break;
    case P_LED39: pinMode(39, OUTPUT); digitalWrite(39, HIGH); break;
    case P_CHIPMODEL: logf("TDBG model=%s", ESP.getChipModel()); break;
    case P_FLASHSIZE: logf("TDBG flash=%u", (unsigned)ESP.getFlashChipSize()); break;
    case P_TFTTEXT: tftText(); break;
    case P_PREAMBLE: preamble(); break;
    case P_ARDUINO_PREAMBLE: {
      preamble();
      regs("before_arduino_call");
      step("temperatureRead");
      float c = temperatureRead();
      logf("TDBG arduino temperatureRead=%.1f (returned)", c);
      nextBoot();
    }
    case P_ARDUINO_FRESH: {
      step("temperatureRead");
      float c = temperatureRead();
      logf("TDBG arduino temperatureRead=%.1f (returned)", c);
      nextBoot();
    }
    case P_ARDUINO_ORIGINAL: {
      originalSequence();
      regs("before_arduino_call");
      step("temperatureRead");
      float c = temperatureRead();
      logf("TDBG arduino temperatureRead=%.1f (returned)", c);
      nextBoot();
    }
  }
  probe();
  nextBoot();
}

void loop() {
  static uint32_t last;
  if (millis() - last >= 5000) { last = millis(); Serial.println("TDBG ---- log start"); Serial.print(st.log); Serial.println("TDBG ---- log end"); }
  if (digitalRead(PIN_BOOT) == LOW) { st.magic = 0; delay(300); ESP.restart(); }
}
