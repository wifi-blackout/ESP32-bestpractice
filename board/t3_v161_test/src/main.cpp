// Self-test for a LilyGO T3 (LoRa32) V1.6.1 with an SX1276. Original code; pin
// map from the vendor's hardware page for the board.
//
// The radio is never put into transmit: every radio check is a register access,
// a receive-side measurement or a channel-activity detection, so the test is
// safe with no antenna fitted.
//
// Output: lines "T3TEST/1 <PASS|FAIL|INFO> <name> key=value ..." on the serial
// port (115200), repeated every 10 s, and a short form on the OLED. The board
// has no user button: send 'r' on the serial port, or press RST, to rerun.
#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include <SD.h>
#include <WiFi.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <esp_chip_info.h>
#include <esp_system.h>

static const int T3_OLED_SDA = 21, T3_OLED_SCL = 22;
static const int T3_SD_CS = 13, T3_SD_MOSI = 15, T3_SD_MISO = 2, T3_SD_SCK = 14;
static const int T3_LORA_SCK = 5, T3_LORA_MISO = 19, T3_LORA_MOSI = 27, T3_LORA_CS = 18, T3_LORA_RST = 23;
static const int T3_LORA_DIO0 = 26, T3_LORA_DIO1 = 33, T3_LORA_DIO2 = 32;
static const int PIN_BAT = 35, PIN_LED = 25;

static SPIClass sdSPI(HSPI);
static Adafruit_SSD1306 oled(128, 64, &Wire, -1);
static bool oledOk;
static String report;
static int nPass, nFail, runNo, row;

static void emit(const char *verdict, const char *name, const String &detail, const String &shortText) {
  String line = String("T3TEST/1 ") + verdict + " " + name + " " + detail;
  report += line + "\n";
  Serial.println(line);
  if (!strcmp(verdict, "PASS")) nPass++;
  if (!strcmp(verdict, "FAIL")) nFail++;
  if (oledOk && row < 8) {
    oled.setCursor(0, row * 8);
    oled.print(String(verdict[0] == 'P' ? "+" : verdict[0] == 'F' ? "X" : " ") + name + " " + shortText);
    oled.display();
    row++;
  }
}

static int level(int pin, uint8_t mode) { pinMode(pin, mode); delay(2); return digitalRead(pin); }

// ---------------------------------------------------------------- chip
static void testChip() {
  esp_chip_info_t ci;
  esp_chip_info(&ci);
  emit("INFO", "chip", String("model=") + ESP.getChipModel() + " rev=v" + (ci.revision / 100) + "." + (ci.revision % 100) + " cores=" + ci.cores +
       " cpu_mhz=" + getCpuFrequencyMhz() + " flash_mb=" + (ESP.getFlashChipSize() >> 20) + " psram=" + ESP.getPsramSize() +
       " free_heap=" + ESP.getFreeHeap() + " reset_reason=" + (int)esp_reset_reason() + " sdk=" + ESP.getSdkVersion(),
       String("v") + (ci.revision / 100) + "." + (ci.revision % 100) + " " + (ESP.getFlashChipSize() >> 20) + "MB rst" + (int)esp_reset_reason());
}

// ---------------------------------------------------------------- OLED and I2C
static void testI2C() {
  Wire.end();                                       // a rerun starts from plain GPIOs
  int sclUp = level(T3_OLED_SCL, INPUT_PULLUP), sdaUp = level(T3_OLED_SDA, INPUT_PULLUP);
  int sclDn = level(T3_OLED_SCL, INPUT_PULLDOWN), sdaDn = level(T3_OLED_SDA, INPUT_PULLDOWN);
  int clocks = 0;
  bool stuck = sclUp && !sdaUp;
  if (stuck) {
    // SDA low with SCL high: a device was reset-interrupted mid-byte and is still driving its bit.
    // Clock it out by hand, then send a stop.
    pinMode(T3_OLED_SDA, INPUT_PULLUP);
    pinMode(T3_OLED_SCL, OUTPUT_OPEN_DRAIN);
    while (!digitalRead(T3_OLED_SDA) && clocks < 18) { digitalWrite(T3_OLED_SCL, LOW); delayMicroseconds(10); digitalWrite(T3_OLED_SCL, HIGH); delayMicroseconds(10); clocks++; }
    // Stop: SDA may only change while SCL is low, then rises while SCL is high.
    digitalWrite(T3_OLED_SCL, LOW); delayMicroseconds(10);
    pinMode(T3_OLED_SDA, OUTPUT_OPEN_DRAIN); digitalWrite(T3_OLED_SDA, LOW); delayMicroseconds(10);
    digitalWrite(T3_OLED_SCL, HIGH); delayMicroseconds(10); digitalWrite(T3_OLED_SDA, HIGH); delayMicroseconds(10);
    sdaUp = level(T3_OLED_SDA, INPUT_PULLUP);
    sdaDn = level(T3_OLED_SDA, INPUT_PULLDOWN);
  }
  String lines = String("scl_up=") + sclUp + " scl_down=" + sclDn + " sda_up=" + sdaUp + " sda_down=" + sdaDn +
                 " sda_low_at_start=" + (stuck ? "yes" : "no") + " recovery_clocks=" + clocks;
  if (!sclUp || !sdaUp) { emit("FAIL", "i2c", lines + " line_held_low", "line low"); return; }
  Wire.begin(T3_OLED_SDA, T3_OLED_SCL, 400000);
  String found; int n = 0; bool has3c = false;
  for (int a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { found += String(n ? "," : "") + "0x" + String(a, HEX); n++; if (a == 0x3C) has3c = true; }
  }
  oledOk = has3c && oled.begin(SSD1306_SWITCHCAPVCC, 0x3C, false, false);
  if (oledOk) {
    oled.clearDisplay(); oled.fillRect(0, 0, 128, 64, SSD1306_WHITE); oled.display(); delay(700);       // every pixel on
    oled.clearDisplay();
    for (int y = 0; y < 64; y += 8) for (int x = 0; x < 128; x += 8) if (((x ^ y) >> 3) & 1) oled.fillRect(x, y, 8, 8, SSD1306_WHITE);
    oled.display(); delay(700);                                                                          // checkerboard
    oled.clearDisplay(); oled.drawRect(0, 0, 128, 64, SSD1306_WHITE); oled.setTextSize(2); oled.setTextColor(SSD1306_WHITE);
    oled.setCursor(22, 24); oled.print("T3 TEST"); oled.display(); delay(900);                           // frame on all edges
    oled.clearDisplay(); oled.setTextSize(1); oled.setTextColor(SSD1306_WHITE, SSD1306_BLACK); oled.setTextWrap(false); oled.display();
  }
  emit(oledOk ? "PASS" : "FAIL", "i2c", lines + " external_pullups=" + ((sclDn && sdaDn) ? "yes" : "no") + " devices=" + n +
       (n ? " addr=" + found : "") + " oled_0x3c=" + (has3c ? "ack" : "missing"), found);
}

// ---------------------------------------------------------------- SX1276
static uint8_t rd(uint8_t reg) {
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(T3_LORA_CS, LOW); SPI.transfer(reg & 0x7F); uint8_t v = SPI.transfer(0); digitalWrite(T3_LORA_CS, HIGH);
  SPI.endTransaction();
  return v;
}
static void wr(uint8_t reg, uint8_t v) {
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(T3_LORA_CS, LOW); SPI.transfer(reg | 0x80); SPI.transfer(v); digitalWrite(T3_LORA_CS, HIGH);
  SPI.endTransaction();
}
static void setFreq(uint32_t hz) {
  uint32_t frf = (uint32_t)(((uint64_t)hz << 19) / 32000000ULL);
  wr(0x06, frf >> 16); wr(0x07, frf >> 8); wr(0x08, frf);
}
static bool waitHigh(int pin, uint32_t ms) { uint32_t t0 = millis(); while (millis() - t0 < ms) if (digitalRead(pin)) return true; return false; }

static void testRadio() {
  pinMode(T3_SD_CS, OUTPUT); digitalWrite(T3_SD_CS, HIGH);
  pinMode(T3_LORA_CS, OUTPUT); digitalWrite(T3_LORA_CS, HIGH);
  pinMode(T3_LORA_DIO0, INPUT); pinMode(T3_LORA_DIO1, INPUT); pinMode(T3_LORA_DIO2, INPUT);
  SPI.begin(T3_LORA_SCK, T3_LORA_MISO, T3_LORA_MOSI, T3_LORA_CS);

  // Reset line: change a register, pulse reset, and the register must be back at its default.
  // The chip is in its FSK register bank here, where 0x39 is the node address (default 0x00).
  wr(0x01, 0x00); wr(0x39, 0xA5);
  uint8_t before = rd(0x39);
  pinMode(T3_LORA_RST, OUTPUT); digitalWrite(T3_LORA_RST, LOW); delay(10); digitalWrite(T3_LORA_RST, HIGH); delay(15);
  uint8_t version = rd(0x42), opAfter = rd(0x01), syncAfter = rd(0x39), frfAfter = rd(0x06);
  if (version != 0x12) {
    emit("FAIL", "lora_spi", String("version=0x") + String(version, HEX) + " expected=0x12", String("ver ") + String(version, HEX));
    return;
  }
  emit("PASS", "lora_spi", String("version=0x12 chip=SX1276"), "SX1276 v12");
  bool resetOk = before == 0xA5 && syncAfter != 0xA5 && frfAfter == 0x6C;
  emit(resetOk ? "PASS" : "FAIL", "lora_reset", String("written=0x") + String(before, HEX) + " after_reset=0x" + String(syncAfter, HEX) +
       " frf_msb=0x" + String(frfAfter, HEX) + " opmode_after=0x" + String(opAfter, HEX), resetOk ? "pin ok" : "no effect");

  // Oscillator. The chip leaves sleep only when its 32 MHz reference runs. A plain crystal starts by
  // itself. The TCXO build of this board powers the oscillator from GPIO33 (the pin that is DIO1 on
  // the crystal build), so there the chip stays in sleep until GPIO33 is driven high.
  wr(0x01, 0x00); delay(5); wr(0x01, 0x80); delay(5); wr(0x01, 0x81); delay(10);
  bool tcxo = false, running = rd(0x01) == 0x81;
  if (!running) {
    // On a crystal build GPIO33 is the radio's DIO1 output. Reaching this line there means the
    // crystal did not start; the pin is then driven against DIO1 for about 20 ms before it is released.
    pinMode(T3_LORA_DIO1, OUTPUT); digitalWrite(T3_LORA_DIO1, HIGH); delay(10);
    wr(0x4B, rd(0x4B) | 0x10);                     // RegTcxo: take the reference from the TCXO input
    wr(0x01, 0x81); delay(10);
    running = tcxo = rd(0x01) == 0x81;
    if (!running) pinMode(T3_LORA_DIO1, INPUT);
  }
  emit(running ? "PASS" : "FAIL", "lora_osc", String("reference=") + (!running ? "not_running" : tcxo ? "tcxo_enabled_by_gpio33" : "crystal") +
       " opmode=0x" + String(rd(0x01), HEX), !running ? "stuck in sleep" : tcxo ? "TCXO on IO33" : "crystal");
  if (!running) { emit("INFO", "lora_rx", "skipped=oscillator_not_running", "skipped"); return; }
  wr(0x1D, 0x72); wr(0x1E, 0x70); wr(0x26, 0x04); wr(0x0C, 0x23);

  // Receive-side noise floor on five channels across 902-928 MHz.
  static const uint32_t ch[] = {903000000, 909000000, 915000000, 921000000, 927000000};
  String floor; int worst = -200, best = 200; bool modeOk = true;
  for (uint32_t f : ch) {
    wr(0x01, 0x81); setFreq(f); wr(0x01, 0x85); delay(25);
    if ((rd(0x01) & 0x07) != 0x05) modeOk = false;
    long sum = 0; int peak = -200;
    for (int i = 0; i < 40; i++) { int r = -157 + rd(0x1B); sum += r; if (r > peak) peak = r; delay(2); }
    int mean = sum / 40;
    floor += String(floor.length() ? " " : "") + (f / 1000000) + "MHz=" + mean + "/" + peak;
    if (mean > worst) worst = mean; if (mean < best) best = mean;
  }
  // Every channel must read a plausible floor: a dead front end reads a rail. This shows the receiver
  // runs and reports; it does not show that the antenna path or the demodulator work.
  bool rxOk = modeOk && best > -150 && worst < -80;
  emit(rxOk ? "PASS" : "FAIL", "lora_rx", String("mode_readback=") + (modeOk ? "ok" : "bad") + " rssi_dbm_mean/peak " + floor,
       String("floor ") + best + ".." + worst);

  // DIO0: channel-activity detection finishes with CadDone on DIO0.
  wr(0x01, 0x81); setFreq(915000000); wr(0x12, 0xFF); wr(0x40, 0x80);   // DIO0 = CadDone, DIO1 = RxTimeout
  int d0Idle = digitalRead(T3_LORA_DIO0);
  wr(0x01, 0x87);
  bool d0 = waitHigh(T3_LORA_DIO0, 200); uint8_t irq0 = rd(0x12); wr(0x12, 0xFF);
  bool dio0Ok = !d0Idle && d0 && (irq0 & 0x04);
  emit(dio0Ok ? "PASS" : "FAIL", "lora_dio0", String("gpio=") + T3_LORA_DIO0 + " idle=" + d0Idle + " rose=" + d0 + " irq=0x" + String(irq0, HEX),
       dio0Ok ? "CadDone ok" : "no edge");

  if (tcxo) {
    emit("INFO", "lora_dio1", "not_present=gpio33_is_the_tcxo_enable_on_this_board", "is TCXO en");
  } else {
    // DIO1: a single receive with a short symbol timeout ends with RxTimeout on DIO1.
    wr(0x01, 0x81); wr(0x1E, 0x70); wr(0x1F, 0x08); wr(0x12, 0xFF);
    int d1Idle = digitalRead(T3_LORA_DIO1);
    wr(0x01, 0x86);
    bool d1 = waitHigh(T3_LORA_DIO1, 300); uint8_t irq1 = rd(0x12); wr(0x12, 0xFF);
    bool dio1Ok = !d1Idle && d1 && (irq1 & 0x80);
    emit(dio1Ok ? "PASS" : "FAIL", "lora_dio1", String("gpio=") + T3_LORA_DIO1 + " idle=" + d1Idle + " rose=" + d1 + " irq=0x" + String(irq1, HEX),
         dio1Ok ? "RxTimeout ok" : "no edge");
  }

  emit("INFO", "lora_dio2", String("gpio=") + T3_LORA_DIO2 + " level=" + digitalRead(T3_LORA_DIO2) + " not_tested=needs_a_received_packet", "untested");
  emit("INFO", "lora_tx", "not_tested=no_transmission_by_design", "untested");
  wr(0x01, 0x80);                                   // leave the radio asleep
  if (tcxo) digitalWrite(T3_LORA_DIO1, LOW);        // and its oscillator off
}

// ---------------------------------------------------------------- SD
static void testSD() {
  sdSPI.begin(T3_SD_SCK, T3_SD_MISO, T3_SD_MOSI, T3_SD_CS);
  bool ok = SD.begin(T3_SD_CS, sdSPI, 4000000);
  if (!ok || SD.cardType() == CARD_NONE) { emit("INFO", "sd", "card=none", "no card"); SD.end(); return; }
  const char *t = SD.cardType() == CARD_MMC ? "MMC" : SD.cardType() == CARD_SD ? "SDSC" : SD.cardType() == CARD_SDHC ? "SDHC" : "unknown";
  uint32_t mb = (uint32_t)(SD.cardSize() >> 20); int entries = 0;
  File root = SD.open("/");                         // read only
  bool opened = root;                               // close() clears the object, so keep the answer
  if (root) { while (File f = root.openNextFile()) { entries++; f.close(); } root.close(); }
  emit(opened ? "PASS" : "FAIL", "sd", String("card=") + t + " size_mb=" + mb + " root_entries=" + entries, String(t) + " " + mb + "MB");
  SD.end();
}

// ---------------------------------------------------------------- battery
static void testBattery() {
  long sum = 0; int lo = 9999, hi = 0;
  for (int i = 0; i < 32; i++) { int mv = analogReadMilliVolts(PIN_BAT); sum += mv; lo = min(lo, mv); hi = max(hi, mv); delay(2); }
  int pin = sum / 32, bat = pin * 2;                // 100k/100k divider on the board
  const char *guess = bat < 500 ? "no_battery_or_switch_off" : bat > 4250 ? "charger_output_no_battery" : "battery_present";
  emit("INFO", "battery", String("pin_mv=") + pin + " battery_mv=" + bat + " spread_mv=" + (hi - lo) + " guess=" + guess, String(bat) + "mV");
}

// ---------------------------------------------------------------- radios on the ESP32
static void testWifi() {
  WiFi.mode(WIFI_STA);
  int n = WiFi.scanNetworks(), best = -127; long sum = 0;
  for (int i = 0; i < n; i++) { int r = WiFi.RSSI(i); sum += r; best = max(best, r); }
  WiFi.scanDelete(); WiFi.mode(WIFI_OFF);
  if (n <= 0) { emit("FAIL", "wifi", String("aps=") + n, "none"); return; }
  emit("PASS", "wifi", String("aps=") + n + " strongest_dbm=" + best + " mean_dbm=" + (sum / n), String(n) + " AP " + best + "dBm");
}

static void testBle() {
  BLEDevice::init("");
  BLEScan *scan = BLEDevice::getScan();
  scan->setActiveScan(false);
  BLEScanResults *r = scan->start(4, false);
  int n = r ? r->getCount() : -1, best = -127;
  for (int i = 0; i < n; i++) best = max(best, r->getDevice(i).getRSSI());
  scan->clearResults();
  BLEDevice::deinit(false);                         // true would release memory the stack needs for a rerun
  if (n <= 0) { emit("FAIL", "ble", String("devices=") + n, "none"); return; }
  emit("PASS", "ble", String("devices=") + n + " strongest_dbm=" + best + " scan_s=4", String(n) + " dev " + best + "dBm");
}

// ---------------------------------------------------------------- spare pins
static void testPins() {
  // Header pins nothing on the board uses and that have internal pulls. GPIO34, 36 and 39 are
  // input-only with no pulls, so their floating level says nothing and they are only read.
  String s;
  for (int p : {0, 4, 12}) {
    int hi = level(p, INPUT_PULLUP), lo = level(p, INPUT_PULLDOWN);
    pinMode(p, INPUT);
    s += String(s.length() ? " " : "") + "gpio" + p + "=" + (hi && !lo ? "free" : hi && lo ? "held_high" : !hi && !lo ? "held_low" : "odd");
  }
  s += String(" gpio34=") + digitalRead(34) + " gpio36=" + digitalRead(36) + " gpio39=" + digitalRead(39) + " (input_only_raw_level)";
  emit("INFO", "pins", s, "");
}

static void runTests() {
  runNo++; nPass = nFail = 0; row = 0; report = "";
  Serial.println(String("T3TEST/1 INFO run n=") + runNo + " uptime_ms=" + millis());
  report += String("T3TEST/1 INFO run n=") + runNo + "\n";
  testI2C();                 // first, so the OLED can show the rest
  testChip();
  testRadio();
  testSD();
  testBattery();
  testWifi();
  testBle();
  testPins();
  String sum = String("passed=") + nPass + " failed=" + nFail;
  report += String("T3TEST/1 ") + (nFail ? "FAIL" : "PASS") + " summary " + sum + "\n";
  Serial.println(String("T3TEST/1 ") + (nFail ? "FAIL" : "PASS") + " summary " + sum);
  if (oledOk) {
    oled.fillRect(0, 56, 128, 8, SSD1306_BLACK); oled.setCursor(0, 56);
    oled.print(String(nFail ? "FAIL " : "PASS ") + nPass + " ok " + nFail + " bad #" + runNo); oled.display();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  delay(300);
  runTests();
}

void loop() {
  static uint32_t lastReport, lastLed; static bool led;
  uint32_t now = millis();
  if (now - lastLed >= 500) { lastLed = now; led = !led; digitalWrite(PIN_LED, led); }
  while (Serial.available()) if (Serial.read() == 'r') { runTests(); lastReport = millis(); }
  if (now - lastReport >= 10000) { lastReport = now; Serial.print(report); }
}
