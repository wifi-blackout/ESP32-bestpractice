// Self-test for a bare ESP32-S3 development board (N16R8: 16 MB flash, 8 MB
// octal PSRAM) with nothing wired to its headers. Original code.
//
// Output: lines "S3TEST/1 <PASS|FAIL|INFO> <name> key=value ..." on UART0
// (the USB-UART bridge port) at 115200 baud, repeated every 10 s. BOOT (GPIO0)
// or the character 'r' reruns the tests.
//
// Between runs the addressable LED is tested on both pins boards of this layout
// use for it (GPIO48 on older boards, GPIO38 on newer ones): four red blinks,
// then red, green, blue, white on GPIO48; three white blinks, then the same
// colours on GPIO38. Which colour sequence lights is something only a person
// can see.
#include <Arduino.h>
#include <WiFi.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <esp_chip_info.h>
#include <esp_heap_caps.h>
#include <esp_system.h>

// Header pins with pull resistors. Left out: 0 (BOOT), 19 and 20 (USB), 26 to 32 (flash),
// 33 to 37 (octal PSRAM), 43 and 44 (UART0, the console), 45 and 46 (boot straps; read only).
static const int PINS[] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 38, 39, 40, 41, 42, 47, 48};
static const int NPINS = sizeof PINS / sizeof PINS[0];
static const int PIN_BOOT = 0;
static const int LED_PINS[] = {48, 38};
static bool held[sizeof PINS / sizeof PINS[0]];   // set by the pull test: something outside holds the pin

static String report;
static int nPass, nFail, runNo;
static uint32_t bootPresses;

static void emit(const char *verdict, const char *name, const String &detail) {
  String line = String("S3TEST/1 ") + verdict + " " + name + " " + detail;
  report += line + "\n";
  Serial.println(line);
  if (!strcmp(verdict, "PASS")) nPass++;
  if (!strcmp(verdict, "FAIL")) nFail++;
}
static int level(int pin, uint8_t mode) { pinMode(pin, mode); delay(2); return digitalRead(pin); }
static void add(String &s, int p) { s += String(s.length() ? "," : "") + p; }

static void testChip() {
  esp_chip_info_t ci;
  esp_chip_info(&ci);
  emit("INFO", "chip", String("model=") + ESP.getChipModel() + " rev=v" + (ci.revision / 100) + "." + (ci.revision % 100) +
       " cores=" + ci.cores + " cpu_mhz=" + getCpuFrequencyMhz() + " flash_mb=" + (ESP.getFlashChipSize() >> 20) +
       " free_heap=" + ESP.getFreeHeap() + " reset_reason=" + (int)esp_reset_reason() + " temp_c=" + String(temperatureRead(), 1) +
       " sdk=" + ESP.getSdkVersion());
}

static void testPsram() {
  size_t total = ESP.getPsramSize();
  if (!total) { emit("FAIL", "psram", "size=0"); return; }
  size_t len = heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM) & ~(size_t)0xFFFF;
  uint32_t *p = (uint32_t *)heap_caps_malloc(len, MALLOC_CAP_SPIRAM);
  if (!p) { emit("FAIL", "psram", String("size=") + total + " alloc=failed"); return; }
  size_t words = len / 4, bad = 0;
  uint32_t t0 = millis();
  for (size_t i = 0; i < words; i++) p[i] = (uint32_t)i * 2654435761u ^ 0xA5A5A5A5u;
  for (size_t i = 0; i < words; i++) if (p[i] != ((uint32_t)i * 2654435761u ^ 0xA5A5A5A5u)) bad++;
  for (size_t i = 0; i < words; i++) p[i] = ~((uint32_t)i * 2654435761u);
  for (size_t i = 0; i < words; i++) if (p[i] != ~((uint32_t)i * 2654435761u)) bad++;
  uint32_t ms = millis() - t0;
  heap_caps_free(p);
  emit(bad ? "FAIL" : "PASS", "psram", String("size=") + total + " tested=" + len + " bad_words=" + bad + " ms=" + ms);
}

static void testPulls() {
  String high, low, odd; int freeN = 0;
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    int hi = level(p, INPUT_PULLUP), lo = level(p, INPUT_PULLDOWN);
    pinMode(p, INPUT);
    held[i] = !(hi && !lo);
    if (hi && !lo) freeN++;
    else if (hi && lo) add(high, p);
    else if (!hi && !lo) add(low, p);
    else add(odd, p);
  }
  pinMode(45, INPUT); pinMode(46, INPUT);
  emit(odd.length() ? "FAIL" : "PASS", "pulls", String("free=") + freeN + " of=" + NPINS + " held_high=" + (high.length() ? high : "none") +
       " held_low=" + (low.length() ? low : "none") + " odd=" + (odd.length() ? odd : "none") +
       " strap_raw gpio0=" + digitalRead(0) + " gpio45=" + digitalRead(45) + " gpio46=" + digitalRead(46));
}

static void testBridges() {
  String pairs; int n = 0;
  for (int i = 0; i < NPINS; i++) pinMode(PINS[i], INPUT_PULLUP);
  delay(5);
  bool lowAtStart[NPINS];                           // a pin held low from outside follows nobody
  for (int i = 0; i < NPINS; i++) lowAtStart[i] = !digitalRead(PINS[i]);
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (lowAtStart[i]) continue;
    pinMode(p, OUTPUT); digitalWrite(p, LOW); delay(2);
    for (int j = 0; j < NPINS; j++) if (j != i && !lowAtStart[j] && !digitalRead(PINS[j])) { pairs += String(n ? "," : "") + p + ">" + PINS[j]; n++; }
    pinMode(p, INPUT_PULLUP); delay(1);
  }
  for (int i = 0; i < NPINS; i++) pinMode(PINS[i], INPUT);
  emit(n ? "FAIL" : "PASS", "bridges", String("pins=") + NPINS + " followers=" + (n ? pairs : "none"));
}

// Pins the pull test found held from outside are not driven: that could be a short to a supply.
static void testDrive() {
  String bad, skipped; int tested = 0;
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (held[i]) { add(skipped, p); continue; }
    tested++;
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW); delay(1); int lo = digitalRead(p);
    digitalWrite(p, HIGH); delay(1); int hi = digitalRead(p);
    pinMode(p, INPUT);
    if (lo || !hi) add(bad, p);
  }
  emit(bad.length() ? "FAIL" : "PASS", "drive", String("pins=") + tested + " skipped=" + (skipped.length() ? skipped : "none") +
       " cannot_drive=" + (bad.length() ? bad : "none"));
}

static void testWifi() {
  WiFi.mode(WIFI_STA);
  int n = WiFi.scanNetworks(), best = -127; long sum = 0;
  for (int i = 0; i < n; i++) { int r = WiFi.RSSI(i); sum += r; best = max(best, r); }
  WiFi.scanDelete(); WiFi.mode(WIFI_OFF);
  if (n <= 0) { emit("FAIL", "wifi", String("aps=") + n); return; }
  emit("PASS", "wifi", String("aps=") + n + " strongest_dbm=" + best + " mean_dbm=" + (sum / n));
}

static void testBle() {
  BLEDevice::init("");
  BLEScan *scan = BLEDevice::getScan();
  scan->setActiveScan(false);
  BLEScanResults *r = scan->start(4, false);
  int n = r ? r->getCount() : -1, best = -127;
  for (int i = 0; i < n; i++) best = max(best, r->getDevice(i).getRSSI());
  scan->clearResults();
  BLEDevice::deinit(false);                        // true would release memory the stack needs for a rerun
  if (n <= 0) { emit("FAIL", "ble", String("devices=") + n); return; }
  emit("PASS", "ble", String("devices=") + n + " strongest_dbm=" + best + " scan_s=4");
}

static void runTests() {
  runNo++; nPass = nFail = 0; report = "";
  emit("INFO", "run", String("n=") + runNo + " boot_presses=" + bootPresses + " uptime_ms=" + millis());
  testChip();
  testPsram();
  testPulls();
  testBridges();
  testDrive();
  testWifi();
  testBle();
  emit("INFO", "led", "sequence=4_red_blinks,colours_on_gpio48,3_white_blinks,colours_on_gpio38 colours=red,green,blue,white verdict=by_eye");
  emit(nFail ? "FAIL" : "PASS", "summary", String("passed=") + nPass + " failed=" + nFail);
  pinMode(PIN_BOOT, INPUT_PULLUP);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  runTests();
}

// Addressable LED sequence. The LED is on GPIO48 or GPIO38 depending on the board revision, so
// each test is announced by a marker sent to both pins, which shows whichever pin the LED is on:
//   4 red blinks   -> then red, green, blue, white on GPIO48 only
//   3 white blinks -> then red, green, blue, white on GPIO38 only
// A colour sequence that stays dark means the LED is not on that pin.
struct LedStep { int8_t pin; uint8_t r, g, b; uint16_t ms; };   // pin -1 = both pins
#define BLINK(r, g, b) {-1, r, g, b, 200}, {-1, 0, 0, 0, 200}
#define COLOURS(pin) {pin, 40, 0, 0, 600}, {pin, 0, 40, 0, 600}, {pin, 0, 0, 40, 600}, {pin, 30, 30, 30, 600}, {pin, 0, 0, 0, 600}
static const LedStep LED_SEQ[] = {
  BLINK(40, 0, 0), BLINK(40, 0, 0), BLINK(40, 0, 0), BLINK(40, 0, 0), {-1, 0, 0, 0, 600},
  COLOURS(48),
  BLINK(30, 30, 30), BLINK(30, 30, 30), BLINK(30, 30, 30), {-1, 0, 0, 0, 600},
  COLOURS(38),
  {-1, 0, 0, 0, 1500},
};
static const int LED_NSTEPS = sizeof LED_SEQ / sizeof LED_SEQ[0];
static int ledIndex;
static uint32_t ledNext;

static void ledRestart() { ledIndex = 0; ledNext = 0; }
static void ledService() {
  if ((int32_t)(millis() - ledNext) < 0) return;
  const LedStep &st = LED_SEQ[ledIndex];
  for (int pin : LED_PINS) {
    if (st.pin == -1 || st.pin == pin) rgbLedWrite(pin, st.r, st.g, st.b);
    else rgbLedWrite(pin, 0, 0, 0);
  }
  ledNext = millis() + st.ms;
  ledIndex = (ledIndex + 1) % LED_NSTEPS;
}

void loop() {
  static uint32_t lastReport; static bool wasDown;
  uint32_t now = millis();
  ledService();
  bool rerun = false;
  while (Serial.available()) if (Serial.read() == 'r') rerun = true;
  bool down = digitalRead(PIN_BOOT) == LOW;
  if (down && !wasDown) { bootPresses++; delay(30); while (digitalRead(PIN_BOOT) == LOW) delay(10); rerun = true; }
  wasDown = down;
  if (rerun) { runTests(); lastReport = millis(); ledRestart(); }
  if (now - lastReport >= 10000) { lastReport = now; Serial.print(report); }
}
