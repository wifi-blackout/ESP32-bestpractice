// Bluetooth LE scan and IEEE 802.15.4 channel survey for an ESP32-C5 board. Both radios share the
// 2.4 GHz antenna with WiFi, which stays off here.
//
// Output lines start with "C5RADIO/1". The finished report is repeated every 10 s so the host need
// not be listening. Press BOOT to run again.
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <esp_ieee802154.h>

static const int PIN_BOOT = 28;
static const int PIN_LED  = 23;   // lit when low
static const int BLE_PASSES = 3;
static const int BLE_SECONDS = 5;
static const int ED_SAMPLES = 8;
static const uint32_t ED_SYMBOLS = 1000;    // 16 us each: 16 ms per sample
static const uint32_t LISTEN_MS = 1000;     // promiscuous listening per channel

static String s_report;

static void line(const char *fmt, ...)
{
  char buf[220];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof buf, fmt, ap);
  va_end(ap);
  Serial.println(buf);
  s_report += buf;
  s_report += '\n';
}

// ---------------------------------------------------------------- 802.15.4 callbacks (ISR context)
static volatile bool s_ed_done;
static volatile int8_t s_ed_power;
static volatile uint32_t s_frames;
static volatile int s_frame_best;

extern "C" void esp_ieee802154_energy_detect_done(int8_t power)
{
  s_ed_power = power;
  s_ed_done = true;
}

extern "C" void esp_ieee802154_receive_done(uint8_t *frame, esp_ieee802154_frame_info_t *info)
{
  s_frames = s_frames + 1;
  if (info->rssi > s_frame_best) s_frame_best = info->rssi;
  esp_ieee802154_receive_handle_done(frame);
}

// ---------------------------------------------------------------- Bluetooth LE
struct Dev { uint8_t addr[6]; int seen; long sum; int best; bool named; };
static const int MAX_DEV = 200;
static Dev s_dev[MAX_DEV];
static int s_ndev;

static void ble_scan()
{
  s_ndev = 0;
  int dropped = 0;
  BLEDevice::init("");
  BLEScan *scan = BLEDevice::getScan();
  scan->setActiveScan(true);
  scan->setInterval(100);
  scan->setWindow(99);
  for (int p = 0; p < BLE_PASSES; p++) {
    BLEScanResults *r = scan->start(BLE_SECONDS, false);
    int n = r ? r->getCount() : -1;
    for (int i = 0; i < n; i++) {
      BLEAdvertisedDevice d = r->getDevice(i);
      const uint8_t *a = d.getAddress().getNative();
      int rssi = d.getRSSI(), k;
      for (k = 0; k < s_ndev; k++) if (!memcmp(s_dev[k].addr, a, 6)) break;
      if (k == s_ndev) {
        if (s_ndev >= MAX_DEV) { dropped++; continue; }
        memcpy(s_dev[k].addr, a, 6);
        s_dev[k].seen = 0; s_dev[k].sum = 0; s_dev[k].best = -200; s_dev[k].named = false;
        s_ndev++;
      }
      s_dev[k].seen++;
      s_dev[k].sum += rssi;
      if (rssi > s_dev[k].best) s_dev[k].best = rssi;
      if (d.haveName()) s_dev[k].named = true;
    }
    Serial.printf("C5RADIO/1 PASS ble n=%d found=%d\n", p + 1, n);
    scan->clearResults();
  }
  int top = -200, named = 0, strong = 0; long tot = 0;
  for (int k = 0; k < s_ndev; k++) {
    int avg = s_dev[k].sum / s_dev[k].seen;
    tot += avg;
    if (avg > top) top = avg;
    if (avg >= -70) strong++;
    if (s_dev[k].named) named++;
  }
  if (s_ndev) line("C5RADIO/1 BLE devices=%d strongest_avg=%d mean_avg=%ld at_or_above_-70dBm=%d named=%d dropped=%d passes=%dx%ds",
                   s_ndev, top, tot / s_ndev, strong, named, dropped, BLE_PASSES, BLE_SECONDS);
  else         line("C5RADIO/1 BLE devices=0 passes=%dx%ds", BLE_PASSES, BLE_SECONDS);
  BLEDevice::deinit(true);
}

// ---------------------------------------------------------------- IEEE 802.15.4
static void ieee_survey()
{
  esp_err_t e = esp_ieee802154_enable();
  if (e != ESP_OK) { line("C5RADIO/1 FAIL 802.15.4 enable err=0x%x", e); return; }
  esp_ieee802154_set_promiscuous(true);
  esp_ieee802154_set_rx_when_idle(true);
  uint32_t total = 0;
  int timeouts = 0;
  for (int ch = 11; ch <= 26; ch++) {
    esp_ieee802154_set_channel(ch);
    int mx = -128; long sum = 0; int got = 0;
    for (int s = 0; s < ED_SAMPLES; s++) {
      s_ed_done = false;
      if (esp_ieee802154_energy_detect(ED_SYMBOLS) != ESP_OK) { timeouts++; continue; }
      uint32_t t0 = millis();
      while (!s_ed_done && millis() - t0 < 200) delay(1);
      if (!s_ed_done) { timeouts++; continue; }
      int p = s_ed_power;
      got++; sum += p;
      if (p > mx) mx = p;
    }
    s_frames = 0;
    s_frame_best = -128;
    esp_ieee802154_receive();
    delay(LISTEN_MS);
    esp_ieee802154_sleep();
    uint32_t f = s_frames;
    total += f;
    char best[12] = "-";
    if (f) snprintf(best, sizeof best, "%d", (int)s_frame_best);
    if (got) line("C5RADIO/1 154 ch=%d freq=%dMHz energy_max=%d energy_mean=%ld frames=%u frame_best_rssi=%s",
                  ch, 2405 + 5 * (ch - 11), mx, sum / got, (unsigned)f, best);
    else     line("C5RADIO/1 154 ch=%d freq=%dMHz energy=none frames=%u", ch, 2405 + 5 * (ch - 11), (unsigned)f);
  }
  line("C5RADIO/1 154 total_frames=%u energy_timeouts=%d listen_ms_per_channel=%u", (unsigned)total, timeouts,
       (unsigned)LISTEN_MS);
  esp_ieee802154_disable();
}

static void run()
{
  s_report = "";
  digitalWrite(PIN_LED, LOW);
  line("C5RADIO/1 INFO chip=%s rev=v%d.%d", ESP.getChipModel(), ESP.getChipRevision() / 100, ESP.getChipRevision() % 100);
  ble_scan();
  ieee_survey();
  line("C5RADIO/1 DONE");
  digitalWrite(PIN_LED, HIGH);
}

void setup()
{
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  delay(1500);
  run();
}

void loop()
{
  static uint32_t last;
  if (digitalRead(PIN_BOOT) == LOW) {
    while (digitalRead(PIN_BOOT) == LOW) delay(20);
    Serial.println("C5RADIO/1 INFO boot_button pressed: running again");
    run();
    last = millis();
  }
  if (millis() - last >= 10000) {
    last = millis();
    Serial.printf("\nC5RADIO/1 REPORT uptime_s=%u (press BOOT to run again)\n%s", (unsigned)(millis() / 1000), s_report.c_str());
  }
  delay(20);
}
