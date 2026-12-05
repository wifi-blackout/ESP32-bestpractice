// Self-test for a Waveshare ESP32-C6-LCD-1.47. Original code; the pin map is the vendor's
// documentation, and the test reports what it can check of it.
//
// Output: lines "C6LCD/1 <PASS|FAIL|INFO> <name> key=value ..." on the USB Serial/JTAG port,
// repeated every 10 s, and a short form on the display. BOOT (GPIO9) or the character 'r' reruns.
// Between runs the addressable LED shows red, green, blue, white, off. Whether the display and
// the LED show what they are told is something only a person can see.
#include <Arduino.h>
#include <SPI.h>
#include <SD.h>
#include <WiFi.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
#include <esp_chip_info.h>
#include <esp_system.h>

static const int PIN_BOOT = 9, PIN_LED = 8;
static const int BUS_MISO = 5, BUS_MOSI = 6, BUS_SCK = 7;          // display and card share these
static const int TFT_CS = 14, TFT_DC = 15, TFT_RST = 21, TFT_BL = 22;
static const int SD_CS = 4;

// The package (QFN32) bonds out GPIO0 to 9 and 12 to 23. These ten have no part on the board.
static const int PINS[] = {0, 1, 2, 3, 16, 17, 18, 19, 20, 23};
static const int NPINS = sizeof PINS / sizeof PINS[0];
static bool held[sizeof PINS / sizeof PINS[0]];
// Pins the board uses, sampled once before anything drives them. 12 and 13 (USB) are left alone.
static const int BOARD_PINS[] = {4, 5, 6, 7, 8, 9, 14, 15, 21, 22};
static const int NBOARD = sizeof BOARD_PINS / sizeof BOARD_PINS[0];
static String boardPulls;

static SPIClass bus(FSPI);
static Adafruit_ST7789 tft(&bus, TFT_CS, TFT_DC, TFT_RST);

static String report;
static int nPass, nFail, runNo, row;
static uint32_t bootPresses;

static void emit(const char *verdict, const char *name, const String &detail, const String &shortText) {
  String line = String("C6LCD/1 ") + verdict + " " + name + " " + detail;
  report += line + "\n";
  Serial.println(line);
  if (!strcmp(verdict, "PASS")) nPass++;
  if (!strcmp(verdict, "FAIL")) nFail++;
  uint16_t c = !strcmp(verdict, "PASS") ? ST77XX_GREEN : !strcmp(verdict, "FAIL") ? ST77XX_RED : ST77XX_WHITE;
  tft.setTextColor(c, ST77XX_BLACK);
  tft.setCursor(2, 2 + row * 10);
  tft.print((String(name) + " " + shortText).substring(0, 52));
  row++;
}
static int level(int pin, uint8_t mode) { pinMode(pin, mode); delay(2); return digitalRead(pin); }
static void add(String &s, int p) { s += String(s.length() ? "," : "") + p; }

// Called once, first thing in setup(): free = follows the internal pulls; high or low = held from outside.
static void sampleBoardPins() {
  for (int i = 0; i < NBOARD; i++) {
    int p = BOARD_PINS[i];
    int hi = level(p, INPUT_PULLUP), lo = level(p, INPUT_PULLDOWN);
    pinMode(p, INPUT);
    boardPulls += String(i ? " " : "") + "gpio" + p + "=" + (hi && !lo ? "free" : hi && lo ? "high" : !hi && !lo ? "low" : "odd");
  }
}

static void testChip() {
  esp_chip_info_t ci;
  esp_chip_info(&ci);
  uint32_t flash = ESP.getFlashChipSize();
  emit("INFO", "chip", String("model=") + ESP.getChipModel() + " rev=v" + (ci.revision / 100) + "." + (ci.revision % 100) +
       " cores=" + ci.cores + " cpu_mhz=" + getCpuFrequencyMhz() + " flash_mb=" + (flash >> 20) + " free_heap=" + ESP.getFreeHeap() +
       " reset_reason=" + (int)esp_reset_reason() + " temp_c=" + String(temperatureRead(), 1) + " sdk=" + ESP.getSdkVersion(),
       String(ESP.getChipModel()) + " v" + (ci.revision / 100) + "." + (ci.revision % 100) + " " + (flash >> 20) + "MB rst" + (int)esp_reset_reason());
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
  emit(odd.length() ? "FAIL" : "PASS", "pulls", String("free=") + freeN + " of=" + NPINS + " held_high=" + (high.length() ? high : "none") +
       " held_low=" + (low.length() ? low : "none") + " odd=" + (odd.length() ? odd : "none"),
       String("free ") + freeN + "/" + NPINS + " hi:" + (high.length() ? high : "-") + " lo:" + (low.length() ? low : "-"));
  emit("INFO", "board_pins", boardPulls + " sampled=at_start_before_any_driver", "sampled, see serial");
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
  emit(n ? "FAIL" : "PASS", "bridges", String("pins=") + NPINS + " followers=" + (n ? pairs : "none"), n ? pairs : String("none"));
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
       " cannot_drive=" + (bad.length() ? bad : "none"), String(tested) + " pins bad:" + (bad.length() ? bad : "-"));
}

static void testSD() {
  bool ok = false;
  for (int i = 0; i < 3 && !ok; i++) { ok = SD.begin(SD_CS, bus, 4000000); if (!ok) delay(100); }
  if (!ok || SD.cardType() == CARD_NONE) { emit("INFO", "sd", "card=none", "no card"); SD.end(); return; }
  const char *t = SD.cardType() == CARD_MMC ? "MMC" : SD.cardType() == CARD_SD ? "SDSC" : SD.cardType() == CARD_SDHC ? "SDHC" : "unknown";
  uint32_t mb = (uint32_t)(SD.cardSize() >> 20);
  int entries = 0;
  File root = SD.open("/");                       // read only: the card is not written to
  bool opened = root;                             // close() clears the object, so keep the answer
  if (root) { while (File f = root.openNextFile()) { entries++; f.close(); } root.close(); }
  emit(opened ? "PASS" : "FAIL", "sd", String("card=") + t + " size_mb=" + mb + " root_entries=" + entries,
       String(t) + " " + mb + "MB " + entries + " entries");
  SD.end();
}

static void testWifi() {
  WiFi.mode(WIFI_STA);
  int n = WiFi.scanNetworks(), best = -127; long sum = 0;
  for (int i = 0; i < n; i++) { int r = WiFi.RSSI(i); sum += r; best = max(best, r); }
  WiFi.scanDelete(); WiFi.mode(WIFI_OFF);
  if (n <= 0) { emit("FAIL", "wifi", String("aps=") + n, "no networks"); return; }
  emit("PASS", "wifi", String("aps=") + n + " strongest_dbm=" + best + " mean_dbm=" + (sum / n), String(n) + " APs best " + best + " dBm");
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
  if (n <= 0) { emit("FAIL", "ble", String("devices=") + n, "no devices"); return; }
  emit("PASS", "ble", String("devices=") + n + " strongest_dbm=" + best + " scan_s=4", String(n) + " devices best " + best + " dBm");
}

static void displayPattern() {
  static const uint16_t c[] = {ST77XX_RED, ST77XX_GREEN, ST77XX_BLUE, ST77XX_WHITE};
  static const char *n[] = {"RED", "GREEN", "BLUE", "WHITE"};
  for (int i = 0; i < 4; i++) {
    tft.fillScreen(c[i]);
    tft.setTextSize(3);
    tft.setTextColor(i == 3 ? ST77XX_BLACK : ST77XX_WHITE);
    tft.setCursor(100, 75);
    tft.print(n[i]);
    delay(600);
  }
  // One-pixel frame: all four edges visible means the 172x320 offsets are right.
  tft.fillScreen(ST77XX_BLACK);
  tft.drawRect(0, 0, tft.width(), tft.height(), ST77XX_YELLOW);
  for (int d = 0; d <= 255; d += 5) { ledcWrite(TFT_BL, d); delay(8); }   // backlight ramp, dark to full
  delay(600);
  tft.setTextSize(1);
}

static void runTests() {
  runNo++; nPass = nFail = 0; row = 0; report = "";
  displayPattern();
  emit("INFO", "run", String("n=") + runNo + " boot_presses=" + bootPresses + " uptime_ms=" + millis(), String("#") + runNo + " C6-LCD-1.47 self-test");
  testChip();
  testPulls();
  testBridges();
  testDrive();
  testSD();
  testWifi();
  testBle();
  emit("INFO", "display", "sequence=red,green,blue,white,yellow_frame,backlight_ramp size=320x172 verdict=by_eye", "R,G,B,W + yellow frame?");
  emit("INFO", "led", "gpio=8 sequence=red,green,blue,white,off verdict=by_eye", "LED: red,green,blue,white?");
  emit(nFail ? "FAIL" : "PASS", "summary", String("passed=") + nPass + " failed=" + nFail, String("pass ") + nPass + " fail " + nFail + "  BOOT=rerun");
  pinMode(PIN_BOOT, INPUT_PULLUP);
}

void setup() {
  sampleBoardPins();
  Serial.begin(115200);
  pinMode(SD_CS, OUTPUT); digitalWrite(SD_CS, HIGH);    // keep the card off the shared bus while the display starts
  pinMode(PIN_BOOT, INPUT_PULLUP);
  ledcAttach(TFT_BL, 4000, 8);
  ledcWrite(TFT_BL, 255);
  bus.begin(BUS_SCK, BUS_MISO, BUS_MOSI, -1);
  tft.init(172, 320);
  tft.setRotation(1);
  tft.setTextWrap(false);
  delay(1500);                                          // time for the host to open the port
  runTests();
}

void loop() {
  static const uint8_t COL[][3] = {{40, 0, 0}, {0, 40, 0}, {0, 0, 40}, {30, 30, 30}, {0, 0, 0}};
  static uint32_t lastReport, lastLed; static int ledStep; static bool wasDown;
  uint32_t now = millis();
  if (now - lastLed >= 700) { lastLed = now; rgbLedWrite(PIN_LED, COL[ledStep][0], COL[ledStep][1], COL[ledStep][2]); ledStep = (ledStep + 1) % 5; }
  bool rerun = false;
  while (Serial.available()) if (Serial.read() == 'r') rerun = true;
  bool down = digitalRead(PIN_BOOT) == LOW;
  if (down && !wasDown) { bootPresses++; delay(30); while (digitalRead(PIN_BOOT) == LOW) delay(10); rerun = true; }
  wasDown = down;
  if (rerun) { runTests(); lastReport = millis(); }
  if (now - lastReport >= 10000) { lastReport = now; Serial.print(report); }
}
