// Self-test for a LilyGO ESP32-S2 display dongle. Original code; pin map read
// from the board's factory image (see board/research_notes).
//
// Output: lines "S2TEST/1 <PASS|FAIL|INFO> <name> key=value ..." on the USB
// CDC port, repeated every 10 s so a late monitor still gets them, and a short
// form on the display. BOOT (GPIO0) reruns the tests.
#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <SD.h>
#include <WiFi.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>
#include <esp_chip_info.h>
#include <esp_heap_caps.h>
#include <esp_system.h>
#include <driver/temperature_sensor.h>
#include <soc/sens_struct.h>

static const int PIN_BOOT = 0;
static const int TFT_BL = 33, TFT_CS = 34, TFT_MOSI = 35, TFT_SCK = 36, TFT_DC = 37, TFT_RST = 38;
static const int PIN_LED = 39;
static const int SD_CS = 10, SD_MOSI = 11, SD_SCK = 12, SD_MISO = 13;
static const int I2C_SCL = 43, I2C_SDA = 44;

static SPIClass tftSPI(FSPI);
static SPIClass sdSPI(HSPI);
static Adafruit_ST7789 tft(&tftSPI, TFT_CS, TFT_DC, TFT_RST);

static String report;
static int nPass, nFail, runNo, row;
static volatile uint32_t bootPresses;

static void emit(const char *verdict, const char *name, const String &detail, const String &shortText) {
  String line = String("S2TEST/1 ") + verdict + " " + name + " " + detail;
  report += line + "\n";
  Serial.println(line);
  if (!strcmp(verdict, "PASS")) nPass++;
  if (!strcmp(verdict, "FAIL")) nFail++;
  uint16_t c = !strcmp(verdict, "PASS") ? ST77XX_GREEN : !strcmp(verdict, "FAIL") ? ST77XX_RED : ST77XX_WHITE;
  tft.setTextColor(c, ST77XX_BLACK);
  tft.setCursor(0, row * 10);
  tft.print(String(name) + " " + shortText);
  row++;
}

// Die temperature, with less risk of a reset. The S2 driver waits for the
// sensor's "ready" flag with no timeout and with interrupts off, so a sensor
// that never answers ends in an interrupt-watchdog reset (seen once on this
// board, not reproduced since). Here the flag is checked first, with a timeout,
// and the driver is only called once the sensor has answered. The driver's own
// read that follows still has no timeout, so this catches a sensor that is dead
// at that moment, not one that stops between the two reads.
static void testTemp() {
  static temperature_sensor_handle_t h;
  if (!h) {
    temperature_sensor_config_t cfg = TEMPERATURE_SENSOR_CONFIG_DEFAULT(10, 50);
    if (temperature_sensor_install(&cfg, &h) != ESP_OK || temperature_sensor_enable(h) != ESP_OK) {
      h = NULL;
      emit("FAIL", "temp", "driver=install_failed", "driver failed");
      return;
    }
  }
  SENS.sar_tctrl.tsens_dump_out = 1;
  uint32_t t0 = micros(), us;
  bool ready;
  while (!(ready = SENS.sar_tctrl.tsens_ready) && micros() - t0 < 200000) {}
  us = micros() - t0;
  SENS.sar_tctrl.tsens_dump_out = 0;
  char regs[64];
  snprintf(regs, sizeof regs, "tctrl=%08x tctrl2=%08x", (unsigned)SENS.sar_tctrl.val, (unsigned)SENS.sar_tctrl2.val);
  if (!ready) {
    emit("FAIL", "temp", String("ready=0 waited_us=") + us + " " + regs + " driver_call_skipped", "sensor not ready");
    return;
  }
  float c = NAN;
  esp_err_t e = temperature_sensor_get_celsius(h, &c);
  emit(e == ESP_OK ? "PASS" : "FAIL", "temp", String("temp_c=") + String(c, 1) + " ready_us=" + us + " err=" + (int)e,
       String(c, 1) + " C");
}

static void testChip() {
  esp_chip_info_t ci;
  esp_chip_info(&ci);
  uint32_t flash = ESP.getFlashChipSize();
  emit("INFO", "chip", String("model=") + ESP.getChipModel() + " rev=v" + (ci.revision / 100) + "." + (ci.revision % 100) + " cores=" + ci.cores +
       " cpu_mhz=" + getCpuFrequencyMhz() + " flash_mb=" + (flash >> 20) + " reset_reason=" + (int)esp_reset_reason() +
       " sdk=" + ESP.getSdkVersion(),
       String(ESP.getChipModel()) + " v" + (ci.revision / 100) + "." + (ci.revision % 100) + " " + (flash >> 20) + "MB rst" + (int)esp_reset_reason());
}

static void testPsram() {
  size_t total = ESP.getPsramSize();
  if (!total) { emit("FAIL", "psram", "size=0", "not found"); return; }
  size_t len = heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM) & ~(size_t)0xFFFF;
  uint32_t *p = (uint32_t *)heap_caps_malloc(len, MALLOC_CAP_SPIRAM);
  if (!p) { emit("FAIL", "psram", String("size=") + total + " alloc=failed", "alloc failed"); return; }
  size_t words = len / 4, bad = 0;
  uint32_t t0 = millis();
  for (size_t i = 0; i < words; i++) p[i] = (uint32_t)i * 2654435761u ^ 0xA5A5A5A5u;
  for (size_t i = 0; i < words; i++) if (p[i] != ((uint32_t)i * 2654435761u ^ 0xA5A5A5A5u)) bad++;
  for (size_t i = 0; i < words; i++) p[i] = ~((uint32_t)i * 2654435761u);
  for (size_t i = 0; i < words; i++) if (p[i] != ~((uint32_t)i * 2654435761u)) bad++;
  uint32_t ms = millis() - t0;
  heap_caps_free(p);
  emit(bad ? "FAIL" : "PASS", "psram", String("size=") + total + " tested=" + len + " bad_words=" + bad + " ms=" + ms,
       String(total >> 10) + "K tested " + (len >> 10) + "K bad " + bad);
}

static int level(int pin, uint8_t mode) { pinMode(pin, mode); delay(2); return digitalRead(pin); }

static void testI2C() {
  // Classify the two lines first: a line that cannot be pulled high makes every scan meaningless.
  int sclUp = level(I2C_SCL, INPUT_PULLUP), sclDn = level(I2C_SCL, INPUT_PULLDOWN);
  int sdaUp = level(I2C_SDA, INPUT_PULLUP), sdaDn = level(I2C_SDA, INPUT_PULLDOWN);
  // Bus clear: nine clocks and a stop, because the ROM printed on SCL (UART0 TX) at reset and a
  // device interrupted mid-byte holds SDA low until it is clocked out. Needs SCL to be free.
  if (sclUp) {
    pinMode(I2C_SDA, INPUT_PULLUP);
    pinMode(I2C_SCL, OUTPUT_OPEN_DRAIN);
    for (int i = 0; i < 9; i++) { digitalWrite(I2C_SCL, LOW); delayMicroseconds(5); digitalWrite(I2C_SCL, HIGH); delayMicroseconds(5); }
    digitalWrite(I2C_SCL, LOW); delayMicroseconds(5);
    pinMode(I2C_SDA, OUTPUT_OPEN_DRAIN); digitalWrite(I2C_SDA, LOW); delayMicroseconds(5);
    digitalWrite(I2C_SCL, HIGH); delayMicroseconds(5); digitalWrite(I2C_SDA, HIGH); delayMicroseconds(5);
    if (!sdaUp) { sdaUp = level(I2C_SDA, INPUT_PULLUP); sdaDn = level(I2C_SDA, INPUT_PULLDOWN); }
  }
  String lines = String("scl_up=") + sclUp + " scl_down=" + sclDn + " sda_up=" + sdaUp + " sda_down=" + sdaDn;
  if (!sclUp || !sdaUp) { emit("FAIL", "i2c", lines + " line_held_low", "line held low"); return; }
  Wire.begin(I2C_SDA, I2C_SCL, 100000);
  String found; int n = 0;
  for (int a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { found += String(n ? "," : "") + "0x" + String(a, HEX); n++; }
  }
  Wire.end();
  bool ext = sclDn && sdaDn;  // both stay high against the internal pull-down: external pull-ups fitted
  emit("INFO", "i2c", lines + " external_pullups=" + (ext ? "yes" : "no") + " devices=" + n + (n ? " addr=" + found : ""),
       String(n) + " dev " + found + (ext ? " ext PU" : " no ext PU"));
}

static void testSD() {
  sdSPI.begin(SD_SCK, SD_MISO, SD_MOSI, SD_CS);
  bool ok = false;
  for (int i = 0; i < 4 && !ok; i++) { ok = SD.begin(SD_CS, sdSPI, 4000000); if (!ok) delay(100); }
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
  int n = WiFi.scanNetworks();
  int best = -127; long sum = 0;
  for (int i = 0; i < n; i++) { int r = WiFi.RSSI(i); sum += r; if (r > best) best = r; }
  WiFi.scanDelete();
  WiFi.mode(WIFI_OFF);
  if (n <= 0) { emit("FAIL", "wifi", String("aps=") + n, "no networks"); return; }
  emit("PASS", "wifi", String("aps=") + n + " strongest_dbm=" + best + " mean_dbm=" + (sum / n),
       String(n) + " APs best " + best + " dBm");
}

static void testPins() {
  // Pull classification of the pins nothing on the board is known to use.
  // Skipped: 0 (BOOT), 10-13 (SD), 19/20 (USB), 26-32 (flash, PSRAM), 33-39 (display, LED), 43/44 (I2C),
  // 46 (input only, no pull-up, so it cannot be classified this way).
  static const int pins[] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 18, 21, 40, 41, 42, 45};
  String up, down, follow_n; int nf = 0;
  for (int p : pins) {
    int hi = level(p, INPUT_PULLUP);
    int lo = level(p, INPUT_PULLDOWN);
    pinMode(p, INPUT);
    if (hi && lo) up += String(up.length() ? "," : "") + p;        // held high from outside
    else if (!hi && !lo) down += String(down.length() ? "," : "") + p; // held low from outside
    else nf++;
  }
  emit("INFO", "pins", String("follow_internal_pulls=") + nf + " held_high=" + (up.length() ? up : "none") +
       " held_low=" + (down.length() ? down : "none"),
       String("free ") + nf + " hi:" + (up.length() ? up : "-") + " lo:" + (down.length() ? down : "-"));
}

static void displayPattern() {
  static const uint16_t c[] = {ST77XX_RED, ST77XX_GREEN, ST77XX_BLUE, ST77XX_WHITE};
  static const char *n[] = {"RED", "GREEN", "BLUE", "WHITE"};
  for (int i = 0; i < 4; i++) {
    tft.fillScreen(c[i]);
    tft.setTextSize(3);
    tft.setTextColor(i == 3 ? ST77XX_BLACK : ST77XX_WHITE);
    tft.setCursor(60, 55);
    tft.print(n[i]);
    delay(600);
  }
  // One-pixel frame: all four edges visible means the 240x135 offsets are right.
  tft.fillScreen(ST77XX_BLACK);
  tft.drawRect(0, 0, tft.width(), tft.height(), ST77XX_YELLOW);
  for (int d = 0; d <= 255; d += 5) { ledcWrite(TFT_BL, d); delay(8); }   // backlight ramp
  delay(600);
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextSize(1);
}

static void runTests() {
  runNo++; nPass = nFail = 0; row = 0; report = "";
  displayPattern();
  emit("INFO", "run", String("n=") + runNo + " boot_presses=" + bootPresses + " uptime_ms=" + millis(),
       String("#") + runNo + " S2 dongle self-test");
  testChip();
  testTemp();
  testPsram();
  testI2C();
  testSD();
  testWifi();
  testPins();
  emit(nFail ? "FAIL" : "PASS", "summary", String("passed=") + nPass + " failed=" + nFail,
       String("pass ") + nPass + " fail " + nFail + "  BOOT=rerun");
  tft.setTextColor(ST77XX_YELLOW, ST77XX_BLACK);
  tft.setCursor(0, 125);
  tft.print("display: saw R,G,B,W + yellow frame?");
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
  ledcAttach(TFT_BL, 4000, 8);
  ledcWrite(TFT_BL, 255);
  tftSPI.begin(TFT_SCK, -1, TFT_MOSI, TFT_CS);
  tft.init(135, 240);
  tft.setRotation(1);
  tft.setTextWrap(false);
  delay(1500);          // time for the host to enumerate the CDC port
  runTests();
}

void loop() {
  static uint32_t lastReport, lastLed;
  static bool led, wasDown;
  uint32_t now = millis();
  if (now - lastLed >= 500) { lastLed = now; led = !led; digitalWrite(PIN_LED, led); }
  bool down = digitalRead(PIN_BOOT) == LOW;
  if (down && !wasDown) {
    bootPresses++;
    delay(30);
    while (digitalRead(PIN_BOOT) == LOW) delay(10);
    runTests();
    lastReport = millis();
  }
  wasDown = down;
  if (now - lastReport >= 10000) { lastReport = now; Serial.print(report); }
}
