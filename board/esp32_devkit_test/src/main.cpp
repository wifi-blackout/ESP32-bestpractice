// Self-test for a bare classic-ESP32 development board with nothing wired to
// its headers. Original code.
//
// Output: lines "DKTEST/1 <PASS|FAIL|INFO> <name> key=value ..." at 115200 baud,
// repeated every 10 s. BOOT (GPIO0) or the character 'r' reruns the tests; 'v' switches a
// twice-a-second voltage watch of the input-only pins on and off.
// GPIO2 (the usual on-board LED) toggles every half second between runs.
#include <Arduino.h>
#include <WiFi.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <esp_chip_info.h>
#include <esp_heap_caps.h>
#include <esp_system.h>

// Pins with pull resistors that reach a header on common boards. Left out: 1 and 3 (UART0, the
// console), 6 to 11 (the module's flash), 20, 24, 28 to 31 (not bonded out).
static const int PINS[] = {0, 2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
static const int NPINS = sizeof PINS / sizeof PINS[0];
static const int INPUT_ONLY[] = {34, 35, 36, 39};   // no pulls, no output
static const int PIN_BOOT = 0, PIN_LED = 2;
static bool held[sizeof PINS / sizeof PINS[0]];   // set by the pull test: something outside holds the pin
// GPIO16 and 17 are the in-package flash on PICO chips and the PSRAM on WROVER modules. PSRAM is only
// found by a build that looks for it (-DBOARD_HAS_PSRAM, environment devkit_psram): see the README.
static bool skipPin(int p) { return (p == 16 || p == 17) && (strstr(ESP.getChipModel(), "PICO") || psramFound()); }

static String report;
static int nPass, nFail, runNo;
static uint32_t bootPresses;

static void emit(const char *verdict, const char *name, const String &detail) {
  String line = String("DKTEST/1 ") + verdict + " " + name + " " + detail;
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
       " psram=" + ESP.getPsramSize() + " free_heap=" + ESP.getFreeHeap() + " reset_reason=" + (int)esp_reset_reason() +
       " sdk=" + ESP.getSdkVersion());
}

// PSRAM, when the build looked for it and found it: the largest block that can be had, two patterns.
static void testPsram() {
  if (!psramFound()) { emit("INFO", "psram", "found=no"); return; }
  size_t total = ESP.getPsramSize(), len = heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM) & ~3u;
  uint32_t *p = (uint32_t *)heap_caps_malloc(len, MALLOC_CAP_SPIRAM);
  if (!p) { emit("FAIL", "psram", String("size=") + total + " alloc=failed"); return; }
  size_t words = len / 4, bad = 0;
  uint32_t t0 = millis();
  for (size_t i = 0; i < words; i++) p[i] = (uint32_t)i * 2654435761u ^ 0xA5A5A5A5u;
  for (size_t i = 0; i < words; i++) if (p[i] != ((uint32_t)i * 2654435761u ^ 0xA5A5A5A5u)) bad++;
  for (size_t i = 0; i < words; i++) p[i] = ~((uint32_t)i * 2654435761u);
  for (size_t i = 0; i < words; i++) if (p[i] != ~((uint32_t)i * 2654435761u)) bad++;
  heap_caps_free(p);
  emit(bad ? "FAIL" : "PASS", "psram", String("size=") + total + " tested=" + len + " bad_words=" + bad + " ms=" + (millis() - t0));
}

// Each pin against its own internal pull-up and pull-down. A free pin follows both.
static void testPulls() {
  String high, low, odd; int freeN = 0; bool ledLow = false;
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (skipPin(p)) { held[i] = true; continue; }
    int hi = level(p, INPUT_PULLUP), lo = level(p, INPUT_PULLDOWN);
    pinMode(p, INPUT);
    held[i] = !(hi && !lo);
    // An LED and its resistor to ground hold the LED pin below the input threshold against the weak
    // internal pull-up. That is a normal board, not a fault, and the pin is still safe to drive.
    if (p == PIN_LED && !hi && !lo) { ledLow = true; held[i] = false; continue; }
    if (hi && !lo) freeN++;
    else if (hi && lo) add(high, p);
    else if (!hi && !lo) add(low, p);
    else add(odd, p);
  }
  String raw;
  // The input-only pins have no pulls, so only their level and voltage can be reported. A battery
  // divider, where a board has one, is usually on one of them.
  for (int p : INPUT_ONLY) { pinMode(p, INPUT); raw += String(" gpio") + p + "=" + digitalRead(p) + "/" + analogReadMilliVolts(p) + "mV"; }
  // Held high is normal for GPIO0 (BOOT pull-up).
  bool ok = !low.length() && !odd.length();
  emit(ok ? "PASS" : "FAIL", "pulls", String("free=") + freeN + " of=" + NPINS + " held_high=" + (high.length() ? high : "none") +
       " held_low=" + (low.length() ? low : "none") + " odd=" + (odd.length() ? odd : "none") + " led_pin_gpio" + PIN_LED + "=" + (ledLow ? "held_low_as_an_led_would" : "free") +
       " input_only_raw" + raw);
}

// Walking zero: every pin pulled up, one driven low at a time. Any other pin that follows is bridged to it.
static void testBridges() {
  String pairs; int n = 0;
  for (int i = 0; i < NPINS; i++) if (!skipPin(PINS[i])) pinMode(PINS[i], INPUT_PULLUP);
  delay(5);
  bool lowAtStart[NPINS];
  for (int i = 0; i < NPINS; i++) lowAtStart[i] = !skipPin(PINS[i]) && !digitalRead(PINS[i]);
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (skipPin(p) || lowAtStart[i]) continue;   // already low from outside: reported by the pull test
    pinMode(p, OUTPUT); digitalWrite(p, LOW); delay(2);
    for (int j = 0; j < NPINS; j++) {
      if (j == i || skipPin(PINS[j]) || lowAtStart[j]) continue;   // a pin held low from outside follows nobody
      if (!digitalRead(PINS[j])) { pairs += String(n ? "," : "") + p + ">" + PINS[j]; n++; }
    }
    pinMode(p, INPUT_PULLUP); delay(1);
  }
  for (int i = 0; i < NPINS; i++) if (!skipPin(PINS[i])) pinMode(PINS[i], INPUT);
  emit(n ? "FAIL" : "PASS", "bridges", String("pins=") + NPINS + " followers=" + (n ? pairs : "none"));
}

// Every free pin must be able to drive itself low and high and read it back. Pins the pull test found
// held from outside are not driven (that could be a short to a supply), and neither is BOOT: a press
// during the test would short a high output to ground.
static void testDrive() {
  String bad, skipped; int tested = 0;
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (held[i] || p == PIN_BOOT) { add(skipped, p); continue; }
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
  emit(nFail ? "FAIL" : "PASS", "summary", String("passed=") + nPass + " failed=" + nFail);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  runTests();
}

void loop() {
  static uint32_t lastReport, lastLed, lastAdc; static bool led, wasDown, adcWatch;
  uint32_t now = millis();
  if (now - lastLed >= 500) { lastLed = now; led = !led; digitalWrite(PIN_LED, led); }
  bool rerun = false;
  while (Serial.available()) { int c = Serial.read(); if (c == 'r') rerun = true; if (c == 'v') adcWatch = !adcWatch; }
  // 'v' switches a voltage watch on and off: the four input-only pins twice a second, for finding and
  // following a battery divider while a switch is moved or a cell is taken out.
  if (adcWatch && now - lastAdc >= 500) {
    lastAdc = now;
    String l = String("DKTEST/1 INFO adc ms=") + now;
    for (int p : INPUT_ONLY) l += String(" gpio") + p + "=" + analogReadMilliVolts(p) + "mV";
    Serial.println(l);
  }
  bool down = digitalRead(PIN_BOOT) == LOW;
  if (down && !wasDown) { bootPresses++; delay(30); while (digitalRead(PIN_BOOT) == LOW) delay(10); rerun = true; }
  wasDown = down;
  if (rerun) { runTests(); lastReport = millis(); }
  if (!adcWatch && now - lastReport >= 10000) { lastReport = now; Serial.print(report); }
}
