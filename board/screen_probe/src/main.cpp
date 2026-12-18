// Screen discovery for small displays on unknown pins.
//
// 1. pulls    every candidate pin read against its internal pull-up and pull-down
// 2. i2c      a bit-banged scan of every address on every ordered pin pair (or the pairs given)
// 3. oled     a display at 0x3C/0x3D: a RAM read-back test guesses the family (the status byte is only printed)
// 4. spi      "read display ID" (0x04, 0xDA-0xDC, 0xD3) bit-banged on every pin set (or those given)
// 5. tft      reset pin found by watching the sleep bit; backlight by hand
// 6. by eye   frames for the common glass sizes, then keys to move and size the frame
//
// The visible size of a panel cannot be read from its controller: step 6 needs a person.
// Run it with nothing else wired to the pins: steps 2 and 4 drive each candidate pin briefly.

#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>

#ifndef PROBE_PINS
#error "define PROBE_PINS, e.g. -DPROBE_PINS=0,1,2,3"
#endif
#ifndef PROBE_SEARCH
#define PROBE_SEARCH 1
#endif
#ifndef PROBE_AXP192
#define PROBE_AXP192 0
#endif

static const int8_t PINS[] = {PROBE_PINS};
static const int NPINS = sizeof(PINS) / sizeof(PINS[0]);
#ifdef PROBE_I2C_PAIRS
static const int8_t I2C_PAIRS[] = {PROBE_I2C_PAIRS}; // sda, scl, sda, scl ...
#endif
#ifdef PROBE_SPI_SETS
static const int8_t SPI_SETS[] = {PROBE_SPI_SETS}; // clk, sda, cs (-1: tied low), dc, repeated
#endif
#ifdef PROBE_SPI_PINS
static const int8_t SPI_PINS[] = {PROBE_SPI_PINS}; // search for the display among these pins only
#else
#define SPI_PINS PINS
#endif
#ifdef PROBE_SPI_SPARE
static const int8_t SPI_SPARE[] = {PROBE_SPI_SPARE}; // pins that may be reset or backlight
#endif

#define TAG "SCRPROBE/1"
static void report(const char *verdict, const char *name, const char *fmt, ...) {
  char buf[256];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof(buf), fmt, ap);
  va_end(ap);
  Serial.printf(TAG " %s %s %s\n", verdict, name, buf);
}

// ---------------------------------------------------------------- pulls
enum Pull : uint8_t { FOLLOWS, HELD_HIGH, HELD_LOW, ODD };
static bool inputOnly(int p) {
#if CONFIG_IDF_TARGET_ESP32
  return p >= 34 && p <= 39;
#else
  (void)p;
  return false;
#endif
}

static void stepPulls() {
  String follows, high, low, odd;
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (inputOnly(p)) { // no internal pulls: one plain reading
      pinMode(p, INPUT);
      delay(2);
      (digitalRead(p) ? high : low) += String(p) + "(input-only) ";
      continue;
    }
    pinMode(p, INPUT_PULLUP);
    delay(3);
    int up = digitalRead(p);
    pinMode(p, INPUT_PULLDOWN);
    delay(3);
    int down = digitalRead(p);
    pinMode(p, INPUT);
    Pull r = up && !down ? FOLLOWS : up && down ? HELD_HIGH : !up && !down ? HELD_LOW : ODD;
    (r == FOLLOWS ? follows : r == HELD_HIGH ? high : r == HELD_LOW ? low : odd) += String(p) + " ";
  }
  report("INFO", "pulls", "follow_internal=[%s] held_high=[%s] held_low=[%s] odd=[%s]",
         follows.c_str(), high.c_str(), low.c_str(), odd.c_str());
}

// ---------------------------------------------------------------- bit-banged I2C
static int gSda = -1, gScl = -1;
static const int I2C_HALF_US = 12;
static inline void odRelease(int p) { digitalWrite(p, HIGH); }
static inline void odLow(int p) { digitalWrite(p, LOW); }
static void i2cAttach(int sda, int scl) {
  gSda = sda;
  gScl = scl;
  pinMode(sda, OUTPUT_OPEN_DRAIN | PULLUP);
  pinMode(scl, OUTPUT_OPEN_DRAIN | PULLUP);
  odRelease(sda);
  odRelease(scl);
  delayMicroseconds(60);
}
static void i2cDetach() {
  if (gSda >= 0) pinMode(gSda, INPUT);
  if (gScl >= 0) pinMode(gScl, INPUT);
  gSda = gScl = -1;
}
static void i2cStart() {
  odRelease(gSda); odRelease(gScl); delayMicroseconds(I2C_HALF_US);
  odLow(gSda); delayMicroseconds(I2C_HALF_US);
  odLow(gScl); delayMicroseconds(I2C_HALF_US);
}
static void i2cStop() {
  odLow(gSda); delayMicroseconds(I2C_HALF_US);
  odRelease(gScl); delayMicroseconds(I2C_HALF_US);
  odRelease(gSda); delayMicroseconds(I2C_HALF_US);
}
static bool i2cWrite(uint8_t b) { // true = acknowledged
  for (int i = 7; i >= 0; i--) {
    if (b & (1 << i)) odRelease(gSda); else odLow(gSda);
    delayMicroseconds(I2C_HALF_US);
    odRelease(gScl); delayMicroseconds(I2C_HALF_US);
    odLow(gScl);
  }
  odRelease(gSda); delayMicroseconds(I2C_HALF_US);
  odRelease(gScl); delayMicroseconds(I2C_HALF_US);
  bool ack = digitalRead(gSda) == LOW;
  odLow(gScl); delayMicroseconds(I2C_HALF_US);
  return ack;
}
static uint8_t i2cRead(bool ack) {
  uint8_t b = 0;
  odRelease(gSda);
  for (int i = 7; i >= 0; i--) {
    delayMicroseconds(I2C_HALF_US);
    odRelease(gScl); delayMicroseconds(I2C_HALF_US);
    if (digitalRead(gSda)) b |= 1 << i;
    odLow(gScl);
  }
  if (ack) odLow(gSda); else odRelease(gSda);
  delayMicroseconds(I2C_HALF_US);
  odRelease(gScl); delayMicroseconds(I2C_HALF_US);
  odLow(gScl); odRelease(gSda);
  return b;
}
static bool i2cProbe(uint8_t addr) {
  i2cStart();
  bool ack = i2cWrite(addr << 1);
  i2cStop();
  return ack;
}
static bool i2cReadReg(uint8_t addr, uint8_t reg, uint8_t *out, int n) {
  i2cStart();
  if (!i2cWrite(addr << 1) || !i2cWrite(reg)) { i2cStop(); return false; }
  i2cStart();
  if (!i2cWrite((addr << 1) | 1)) { i2cStop(); return false; }
  for (int i = 0; i < n; i++) out[i] = i2cRead(i < n - 1);
  i2cStop();
  return true;
}

struct I2cBus { int8_t sda, scl; uint8_t count; uint8_t addr[16]; };
static I2cBus buses[4];
static int nBuses = 0;

static const char *i2cName(uint8_t a) {
  switch (a) {
    case 0x3C: case 0x3D: return "OLED controller (SSD1306/SH1106 family)";
    case 0x34: return "AXP192/AXP2101 power chip";
    case 0x51: return "BM8563/PCF8563 clock";
    case 0x68: case 0x69: return "MPU6886/MPU6050-type IMU or DS3231";
    case 0x6C: return "SH200Q IMU";
    case 0x38: return "FT6x36 touch or AHT20";
    case 0x15: return "CST816 touch";
    case 0x5D: case 0x14: return "GT911 touch";
    case 0x76: case 0x77: return "BME280/BMP280/BMP388";
    case 0x44: case 0x45: return "SHT3x/SHT4x";
    case 0x40: return "INA219/SHT2x/HDC1080";
    case 0x23: return "BH1750";
    case 0x50: return "EEPROM";
    default: return "";
  }
}

static void scanPair(int sda, int scl) {
  if (sda == scl || inputOnly(sda) || inputOnly(scl)) return;
  i2cAttach(sda, scl);
  if (!digitalRead(sda) || !digitalRead(scl)) { i2cDetach(); return; } // a line that cannot idle high
  // a pair that answers a reserved address or everything is not a bus
  if (i2cProbe(0x01) && i2cProbe(0x02) && i2cProbe(0x7A)) { i2cDetach(); return; }
  uint8_t found[16];
  int n = 0, hits = 0;
  for (uint8_t a = 0x08; a < 0x78; a++) {
    if (i2cProbe(a)) { hits++; if (n < 16) found[n++] = a; }
  }
  i2cDetach();
  if (hits == 0 || hits > 16 || nBuses >= 4) return;
  I2cBus &b = buses[nBuses++];
  b.sda = sda; b.scl = scl; b.count = n;
  memcpy(b.addr, found, n);
}

static void stepI2c() {
  nBuses = 0;
  uint32_t t0 = millis();
  int pairs = 0;
#ifdef PROBE_I2C_PAIRS
  for (size_t i = 0; i + 1 < sizeof(I2C_PAIRS); i += 2) { scanPair(I2C_PAIRS[i], I2C_PAIRS[i + 1]); pairs++; }
#elif PROBE_SEARCH
  for (int i = 0; i < NPINS; i++) for (int j = 0; j < NPINS; j++) if (i != j) { scanPair(PINS[i], PINS[j]); pairs++; }
#endif
  if (!nBuses) { report("INFO", "i2c", "pairs_tried=%d devices=0 ms=%lu", pairs, millis() - t0); return; }
  for (int k = 0; k < nBuses; k++) {
    I2cBus &b = buses[k];
    String list;
    for (int i = 0; i < b.count; i++) {
      char one[80];
      snprintf(one, sizeof(one), "0x%02X%s%s%s ", b.addr[i], *i2cName(b.addr[i]) ? "(" : "", i2cName(b.addr[i]), *i2cName(b.addr[i]) ? ")" : "");
      list += one;
    }
    report("PASS", "i2c", "sda=%d scl=%d devices=%d %s pairs_tried=%d ms=%lu", b.sda, b.scl, b.count, list.c_str(), pairs, millis() - t0);
  }
}

// What else is on the bus, read-only.
static void stepI2cDetails() {
  for (int k = 0; k < nBuses; k++) {
    I2cBus &b = buses[k];
    i2cAttach(b.sda, b.scl);
    for (int i = 0; i < b.count; i++) {
      uint8_t a = b.addr[i], v[4];
      if ((a == 0x68 || a == 0x69) && i2cReadReg(a, 0x75, v, 1)) {
        const char *who = v[0] == 0x19 ? "MPU6886" : v[0] == 0x68 ? "MPU6050" : v[0] == 0x71 ? "MPU9250" : v[0] == 0x70 ? "MPU6500" : "unknown";
        report("INFO", "imu", "addr=0x%02X who_am_i=0x%02X chip=%s", a, v[0], who);
      }
      if (a == 0x6C && i2cReadReg(a, 0x30, v, 1)) report("INFO", "imu", "addr=0x6C chip_id=0x%02X chip=%s", v[0], v[0] == 0x18 ? "SH200Q" : "unknown");
#if PROBE_AXP192
      if (a == 0x34) {
        uint8_t st, en, ldo, dcdc1;
        if (i2cReadReg(a, 0x00, &st, 1) && i2cReadReg(a, 0x12, &en, 1) && i2cReadReg(a, 0x28, &ldo, 1) && i2cReadReg(a, 0x26, &dcdc1, 1)) {
          // LDO2 and LDO3: 1.8 V + 0.1 V per step, LDO2 in the high nibble
          report("INFO", "axp192", "status=0x%02X outputs=0x%02X ldo2=%s %d.%dV ldo3=%s %d.%dV dcdc1=%s usb_present=%d",
                 st, en, en & 0x04 ? "on" : "OFF", (18 + (ldo >> 4)) / 10, (18 + (ldo >> 4)) % 10,
                 en & 0x08 ? "on" : "OFF", (18 + (ldo & 15)) / 10, (18 + (ldo & 15)) % 10, en & 0x01 ? "on" : "OFF", (st >> 5) & 1);
        }
      }
#endif
    }
    i2cDetach();
  }
}

// ---------------------------------------------------------------- OLED identification
struct Oled { bool found; int8_t sda, scl; uint8_t addr, status; bool ramReadable; uint8_t ramCols, ramPages; const char *family; };
static Oled oled;

static bool oledCmds(const uint8_t *c, int n) {
  i2cStart();
  bool ok = i2cWrite(oled.addr << 1) && i2cWrite(0x00);
  for (int i = 0; ok && i < n; i++) ok = i2cWrite(c[i]);
  i2cStop();
  return ok;
}
static bool oledData(const uint8_t *d, int n) {
  i2cStart();
  bool ok = i2cWrite(oled.addr << 1) && i2cWrite(0x40);
  for (int i = 0; ok && i < n; i++) ok = i2cWrite(d[i]);
  i2cStop();
  return ok;
}
static void oledSeek(uint8_t page, uint8_t col) {
  uint8_t c[3] = {(uint8_t)(0xB0 | (page & 0x0F)), (uint8_t)(col & 0x0F), (uint8_t)(0x10 | (col >> 4))};
  oledCmds(c, 3);
}
// SH1106/SH1107 return display RAM on an I2C read (after one dummy byte). The SSD1306 documents no I2C
// read at all, so a failed read-back does not identify the controller: it only fails to show an SH110x.
static bool oledReadRam(uint8_t page, uint8_t col, uint8_t *out, int n) {
  oledSeek(page, col);
  i2cStart();
  if (!i2cWrite(oled.addr << 1) || !i2cWrite(0x40)) { i2cStop(); return false; }
  i2cStart();
  if (!i2cWrite((oled.addr << 1) | 1)) { i2cStop(); return false; }
  i2cRead(true); // dummy
  for (int i = 0; i < n; i++) out[i] = i2cRead(i < n - 1);
  i2cStop();
  return true;
}
static bool oledRamHolds(uint8_t page, uint8_t col, const uint8_t *pat) {
  uint8_t got[4];
  oledSeek(page, col);
  oledData(pat, 4);
  return oledReadRam(page, col, got, 4) && !memcmp(got, pat, 4);
}

static void stepOled() {
  memset(&oled, 0, sizeof(oled));
  for (int k = 0; k < nBuses && !oled.found; k++)
    for (int i = 0; i < buses[k].count; i++)
      if (buses[k].addr[i] == 0x3C || buses[k].addr[i] == 0x3D) {
        oled.found = true; oled.sda = buses[k].sda; oled.scl = buses[k].scl; oled.addr = buses[k].addr[i];
        break;
      }
  if (!oled.found) return;
  i2cAttach(oled.sda, oled.scl);
  i2cStart();
  i2cWrite((oled.addr << 1) | 1);
  oled.status = i2cRead(false);
  i2cStop();
  const uint8_t a[4] = {0xA5, 0x5A, 0x3C, 0xC3}, b[4] = {0x12, 0x48, 0xE7, 0x81};
  bool heldA = oledRamHolds(0, 40, a), heldB = oledRamHolds(0, 40, b); // both tried, whatever the first gives
  oled.ramReadable = heldA && heldB;
  if (oled.ramReadable) {
    // how wide and how tall is the RAM: a column or page that does not exist wraps onto one that does
    const uint8_t z[4] = {0, 0, 0, 0};
    oledSeek(0, 0); oledData(z, 4);
    uint8_t got[4];
    oledSeek(0, 128); oledData(a, 4);
    oledReadRam(0, 0, got, 4);
    oled.ramCols = memcmp(got, a, 4) ? 132 : 128;
    oledSeek(0, 60); oledData(z, 4);
    oledSeek(8, 60); oledData(b, 4);
    oledReadRam(0, 60, got, 4);
    oled.ramPages = memcmp(got, b, 4) ? 16 : 8;
    oled.family = oled.ramPages == 16 ? "SH1107 type (RAM readable, 16 pages)" : oled.ramCols == 132 ? "SH1106 type (RAM readable, 132 columns)" : "SH110x type (RAM readable)";
  } else {
    oled.ramCols = 128; oled.ramPages = 8;
    oled.family = "SSD1306 type (SSD1306/SSD1315/SSD1309: RAM not readable over I2C)";
  }
  i2cDetach();
  report("PASS", "oled", "addr=0x%02X sda=%d scl=%d status=0x%02X ram_readable=%d ram=%dx%d family=\"%s\"",
         oled.addr, oled.sda, oled.scl, oled.status, oled.ramReadable, oled.ramCols, oled.ramPages * 8, oled.family);
}

// ---------------------------------------------------------------- bit-banged SPI with a two-way data line and a D/C pin (ID reads)
struct Tft { bool found; int8_t clk, sda, cs, dc, rst, bl; uint32_t id04, idD3; uint8_t da, db, dc_; const char *chip; };
static Tft tft;

static inline void clkPulseWrite(int clk, int sda, uint8_t b) {
  for (int i = 7; i >= 0; i--) {
    digitalWrite(sda, (b >> i) & 1);
    delayMicroseconds(1);
    digitalWrite(clk, HIGH);
    delayMicroseconds(1);
    digitalWrite(clk, LOW);
  }
}
// Send a command, then read `bits` bits after `dummy` extra clocks. The data line is turned round.
static uint32_t spiReadCmd(int clk, int sda, int cs, int dc, uint8_t cmd, int dummy, int bits, uint8_t pull) {
  digitalWrite(clk, LOW);
  pinMode(clk, OUTPUT);
  pinMode(dc, OUTPUT);
  pinMode(sda, OUTPUT);
  if (cs >= 0) { digitalWrite(cs, HIGH); pinMode(cs, OUTPUT); digitalWrite(cs, LOW); }
  digitalWrite(dc, LOW);
  // the command bit by bit: the panel starts to answer on the last bit's falling clock edge,
  // so the data line must be released before that edge, not after
  for (int i = 7; i >= 1; i--) {
    digitalWrite(sda, (cmd >> i) & 1);
    delayMicroseconds(1);
    digitalWrite(clk, HIGH);
    delayMicroseconds(1);
    digitalWrite(clk, LOW);
  }
  digitalWrite(sda, cmd & 1);
  delayMicroseconds(1);
  digitalWrite(clk, HIGH); // the panel takes the last bit here
  delayMicroseconds(1);
  pinMode(sda, pull);      // released while the clock is still high
  digitalWrite(clk, LOW);
  digitalWrite(dc, HIGH);
  // read timing is far slower than write timing on these controllers: give each edge a microsecond or two
  for (int i = 0; i < dummy; i++) { delayMicroseconds(2); digitalWrite(clk, HIGH); delayMicroseconds(2); digitalWrite(clk, LOW); }
  uint32_t v = 0;
  for (int i = 0; i < bits; i++) {
    delayMicroseconds(2);
    digitalWrite(clk, HIGH);
    delayMicroseconds(1);
    v = (v << 1) | (digitalRead(sda) ? 1 : 0);
    delayMicroseconds(1);
    digitalWrite(clk, LOW);
  }
  if (cs >= 0) digitalWrite(cs, HIGH);
  return v;
}
static void spiRelease(int clk, int sda, int cs, int dc) {
  pinMode(clk, INPUT_PULLUP); pinMode(sda, INPUT_PULLUP); pinMode(dc, INPUT_PULLUP);
  if (cs >= 0) pinMode(cs, INPUT_PULLUP);
}
static bool plain(uint32_t v, int bits) {
  uint32_t all = bits == 32 ? 0xFFFFFFFFu : ((1u << bits) - 1);
  return v == 0 || v == all;
}

static const char *chipFromIds(uint32_t id04, uint32_t idD3) {
  uint8_t a = id04 >> 16, b = id04 >> 8, c = id04;
  if ((idD3 & 0xFFFF) == 0x9341) return "ILI9341";
  if ((idD3 & 0xFFFF) == 0x9342) return "ILI9342";
  if ((idD3 & 0xFFFF) == 0x9488) return "ILI9488";
  if ((idD3 & 0xFFFF) == 0x9486) return "ILI9486";
  if ((idD3 & 0xFFFF) == 0x7796) return "ST7796";
  if (a == 0x85 && b == 0x85 && c == 0x52) return "ST7789V/ST7789V2";
  if (a == 0x81 && b == 0x81 && c == 0xB3) return "ST7789 type (ID 81 81 B3)";
  if (b == 0x89 && c == 0xF0) return "ST7735 type (ST7735S/ST7735R)";
  if (b == 0x9A && c == 0x01) return "GC9A01";
  if (b == 0x91 && c == 0x07) return "GC9107";
  if (b == 0x93 && c == 0x06) return "GC9306";
  if (a == 0x54 && b == 0x80 && c == 0x66) return "ILI9163";
  return "unknown (raw IDs above)";
}

// One pin set answers "read display ID" the same way against both pulls, and not with CS released.
static bool tryTftSet(int clk, int sda, int cs, int dc) {
  if (inputOnly(clk) || inputOnly(sda) || inputOnly(dc) || (cs >= 0 && inputOnly(cs))) return false;
  // 0x04: 24 ID bits after one extra clock. 0xD3 (ILI93xx/ILI94xx/ST7796): a dummy byte, then 00 and two ID
  // bytes; the dummy byte is undefined, so only the low 24 bits are compared.
  const uint32_t D3MASK = 0x00FFFFFF;
  uint32_t up = spiReadCmd(clk, sda, cs, dc, 0x04, 1, 24, INPUT_PULLUP);
  bool ok04 = !plain(up, 24) && up == spiReadCmd(clk, sda, cs, dc, 0x04, 1, 24, INPUT_PULLDOWN);
  uint32_t d3 = spiReadCmd(clk, sda, cs, dc, 0xD3, 0, 32, INPUT_PULLUP);
  bool okD3 = !ok04 && !plain(d3 & D3MASK, 24) && (d3 & D3MASK) == (spiReadCmd(clk, sda, cs, dc, 0xD3, 0, 32, INPUT_PULLDOWN) & D3MASK);
  bool ok = ok04 || okD3;
  if (ok && cs >= 0) {
    // with chip select held high the same clocks must not produce the answer
    digitalWrite(cs, HIGH);
    pinMode(cs, OUTPUT);
    if (ok04) { if (spiReadCmd(clk, sda, -1, dc, 0x04, 1, 24, INPUT_PULLUP) == up) ok = false; }
    else if ((spiReadCmd(clk, sda, -1, dc, 0xD3, 0, 32, INPUT_PULLUP) & D3MASK) == (d3 & D3MASK)) ok = false;
  }
  if (ok) {
    tft.found = true; tft.clk = clk; tft.sda = sda; tft.cs = cs; tft.dc = dc; tft.rst = -1; tft.bl = -1;
    tft.id04 = up; tft.idD3 = d3;
    tft.da = spiReadCmd(clk, sda, cs, dc, 0xDA, 0, 8, INPUT_PULLUP);
    tft.db = spiReadCmd(clk, sda, cs, dc, 0xDB, 0, 8, INPUT_PULLUP);
    tft.dc_ = spiReadCmd(clk, sda, cs, dc, 0xDC, 0, 8, INPUT_PULLUP);
    tft.chip = chipFromIds(up, d3);
  }
  spiRelease(clk, sda, cs, dc);
  return ok;
}

static void tftWriteCmdBB(uint8_t cmd) { // bit-banged, for the few commands sent before the bus is set up
  pinMode(tft.clk, OUTPUT); pinMode(tft.sda, OUTPUT); pinMode(tft.dc, OUTPUT);
  if (tft.cs >= 0) { pinMode(tft.cs, OUTPUT); digitalWrite(tft.cs, LOW); }
  digitalWrite(tft.dc, LOW);
  clkPulseWrite(tft.clk, tft.sda, cmd);
  digitalWrite(tft.dc, HIGH);
  if (tft.cs >= 0) digitalWrite(tft.cs, HIGH);
}
static uint8_t tftPowerMode() { return spiReadCmd(tft.clk, tft.sda, tft.cs, tft.dc, 0x0A, 0, 8, INPUT_PULLUP); }

// The reset pin: wake the panel, pulse each spare pin low, see whether the "sleep out" bit drops.
static void findTftReset(const int8_t *spare, int n) {
  tftWriteCmdBB(0x11);
  delay(130);
  uint8_t awake = tftPowerMode();
  if (!(awake & 0x10)) { report("INFO", "tft_reset", "power_mode=0x%02X sleep-out bit not readable; reset pin not searched", awake); return; }
  for (int i = 0; i < n; i++) {
    int p = spare[i];
    if (p == tft.clk || p == tft.sda || p == tft.cs || p == tft.dc || inputOnly(p)) continue;
    digitalWrite(p, LOW);
    pinMode(p, OUTPUT);
    delay(20);
    pinMode(p, INPUT_PULLUP);
    delay(150);
    uint8_t pm = tftPowerMode();
    if (!(pm & 0x10)) {
      tft.rst = p;
      report("PASS", "tft_reset", "pin=%d power_mode_before=0x%02X after_pulse=0x%02X", p, awake, pm);
      return;
    }
  }
  report("INFO", "tft_reset", "no spare pin resets the panel: reset is tied to the chip's reset or to the supply");
}

static void stepTft() {
  memset(&tft, 0, sizeof(tft));
  uint32_t t0 = millis();
  long tried = 0;
  for (int i = 0; i < NPINS; i++) if (!inputOnly(PINS[i])) pinMode(PINS[i], INPUT_PULLUP); // reset and chip select idle high
  delay(5);
#ifdef PROBE_TFT_RST
  // the reset pin is known: start the panel from reset, so its earlier state cannot hide the answer
  digitalWrite(PROBE_TFT_RST, LOW); pinMode(PROBE_TFT_RST, OUTPUT); delay(20);
  digitalWrite(PROBE_TFT_RST, HIGH); delay(150);
#endif
#ifdef PROBE_SPI_SETS
  for (size_t i = 0; i + 3 < sizeof(SPI_SETS); i += 4) { tried++; if (tryTftSet(SPI_SETS[i], SPI_SETS[i + 1], SPI_SETS[i + 2], SPI_SETS[i + 3])) break; }
#endif
#if PROBE_SEARCH || defined(PROBE_SPI_PINS)
  // chip select tied low first (three pins), then every ordered set of four
  const int NS = sizeof(SPI_PINS) / sizeof(SPI_PINS[0]);
  for (int c = 0; c < NS && !tft.found; c++) for (int d = 0; d < NS && !tft.found; d++) for (int x = 0; x < NS && !tft.found; x++) {
    if (c == d || c == x || d == x) continue;
    tried++;
    tryTftSet(SPI_PINS[c], SPI_PINS[d], -1, SPI_PINS[x]);
  }
  for (int c = 0; c < NS && !tft.found; c++) for (int d = 0; d < NS && !tft.found; d++) for (int s = 0; s < NS && !tft.found; s++) for (int x = 0; x < NS && !tft.found; x++) {
    if (c == d || c == s || c == x || d == s || d == x || s == x) continue;
    tried++;
    tryTftSet(SPI_PINS[c], SPI_PINS[d], SPI_PINS[s], SPI_PINS[x]);
  }
#endif
#ifdef PROBE_SPI_SETS
  if (!tft.found) { // fixed pins and no answer: show what the line did, for a person to judge
    const int8_t *s = SPI_SETS;
#ifdef PROBE_TFT_RST
    // the search above may have used the reset pin in other roles: reset cleanly before these reads
    digitalWrite(PROBE_TFT_RST, LOW); pinMode(PROBE_TFT_RST, OUTPUT); delay(20);
    digitalWrite(PROBE_TFT_RST, HIGH); delay(150);
#endif
    uint32_t up = spiReadCmd(s[0], s[1], s[2], s[3], 0x04, 1, 24, INPUT_PULLUP), down = spiReadCmd(s[0], s[1], s[2], s[3], 0x04, 1, 24, INPUT_PULLDOWN);
    uint32_t st = spiReadCmd(s[0], s[1], s[2], s[3], 0x09, 1, 32, INPUT_PULLUP);
    report("INFO", "spi_raw", "id04_pullup=0x%06lX id04_pulldown=0x%06lX status09=0x%08lX", (unsigned long)up, (unsigned long)down, (unsigned long)st);
    spiRelease(s[0], s[1], s[2], s[3]);
  }
#endif
  if (!tft.found) {
    for (int i = 0; i < NPINS; i++) pinMode(PINS[i], INPUT);
    report("INFO", "spi_display", "sets_tried=%ld answer=none ms=%lu (a panel whose data line cannot be read back stays invisible to this step)", tried, millis() - t0);
    return;
  }
  report("PASS", "spi_display", "clk=%d sda=%d cs=%d dc=%d id04=0x%06lX idDA=0x%02X idDB=0x%02X idDC=0x%02X idD3=0x%08lX chip=\"%s\" sets_tried=%ld ms=%lu",
         tft.clk, tft.sda, tft.cs, tft.dc, (unsigned long)tft.id04, tft.da, tft.db, tft.dc_, (unsigned long)tft.idD3, tft.chip, tried, millis() - t0);
  // The reset search drives each pin it tries low. It is limited to pins named for the display,
  // or to all candidates only when the whole board is declared free to search.
#if defined(PROBE_SPI_SPARE)
  findTftReset(SPI_SPARE, sizeof(SPI_SPARE));
#elif defined(PROBE_SPI_PINS) || PROBE_SEARCH
  findTftReset(SPI_PINS, sizeof(SPI_PINS) / sizeof(SPI_PINS[0]));
#else
  report("INFO", "tft_reset", "not searched: name the pins to try in PROBE_SPI_SPARE or PROBE_SPI_PINS");
#endif
  uint32_t st = spiReadCmd(tft.clk, tft.sda, tft.cs, tft.dc, 0x09, 1, 32, INPUT_PULLUP);
  uint8_t madctl = spiReadCmd(tft.clk, tft.sda, tft.cs, tft.dc, 0x0B, 0, 8, INPUT_PULLUP);
  uint8_t pixfmt = spiReadCmd(tft.clk, tft.sda, tft.cs, tft.dc, 0x0C, 0, 8, INPUT_PULLUP);
  report("INFO", "tft_state", "status=0x%08lX madctl=0x%02X pixel_format=0x%02X power_mode=0x%02X", (unsigned long)st, madctl, pixfmt, tftPowerMode());
  for (int i = 0; i < NPINS; i++) {
    int p = PINS[i];
    if (p != tft.clk && p != tft.sda && p != tft.cs && p != tft.dc && p != tft.rst && !inputOnly(p)) pinMode(p, INPUT);
  }
}

// ---------------------------------------------------------------- drawing: shared 5x7 font
static const uint8_t FONT[][5] = {
  {0x3E,0x51,0x49,0x45,0x3E},{0x00,0x42,0x7F,0x40,0x00},{0x42,0x61,0x51,0x49,0x46},{0x21,0x41,0x45,0x4B,0x31},{0x18,0x14,0x12,0x7F,0x10},
  {0x27,0x45,0x45,0x45,0x39},{0x3C,0x4A,0x49,0x49,0x30},{0x01,0x71,0x09,0x05,0x03},{0x36,0x49,0x49,0x49,0x36},{0x06,0x49,0x49,0x29,0x1E},
  {0x7E,0x11,0x11,0x11,0x7E},{0x7F,0x49,0x49,0x49,0x36},{0x3E,0x41,0x41,0x41,0x22},{0x7F,0x41,0x41,0x22,0x1C},{0x7F,0x49,0x49,0x49,0x41},
  {0x7F,0x09,0x09,0x09,0x01},{0x3E,0x41,0x49,0x49,0x7A},{0x7F,0x08,0x08,0x08,0x7F},{0x00,0x41,0x7F,0x41,0x00},{0x20,0x40,0x41,0x3F,0x01},
  {0x7F,0x08,0x14,0x22,0x41},{0x7F,0x40,0x40,0x40,0x40},{0x7F,0x02,0x0C,0x02,0x7F},{0x7F,0x04,0x08,0x10,0x7F},{0x3E,0x41,0x41,0x41,0x3E},
  {0x7F,0x09,0x09,0x09,0x06},{0x3E,0x41,0x51,0x21,0x5E},{0x7F,0x09,0x19,0x29,0x46},{0x46,0x49,0x49,0x49,0x31},{0x01,0x01,0x7F,0x01,0x01},
  {0x3F,0x40,0x40,0x40,0x3F},{0x1F,0x20,0x40,0x20,0x1F},{0x3F,0x40,0x38,0x40,0x3F},{0x63,0x14,0x08,0x14,0x63},{0x07,0x08,0x70,0x08,0x07},
  {0x61,0x51,0x49,0x45,0x43},
};
static const uint8_t *glyph(char c) {
  if (c >= '0' && c <= '9') return FONT[c - '0'];
  if (c >= 'a' && c <= 'z') c -= 32;
  if (c >= 'A' && c <= 'Z') return FONT[10 + c - 'A'];
  return nullptr;
}

// ---------------------------------------------------------------- the frame being tried
struct Geo { const char *name; int16_t w, h, xoff, yoff; uint8_t mux, compins; };
static Geo geo;
static char geoLetter = '?';
static bool optInvert = false, optBgr = false, optFlip = false;
static uint8_t optShift = 0; // OLED "display offset" (command 0xD3): which panel row the first RAM row lands on
static bool shiftTour = false;
// OLED size tours: the kept frame drawn 5 pixels too large at each end of one axis, then one pixel
// less per end per step. The height tour and the fill test scan every row meanwhile, or rows past the
// kept frame could never light and the tests could not fail.
static bool shrinkTour = false, shrinkWide = false;
static uint8_t shrinkK = 0, fillPhase = 7, shiftAt = 0;
static Geo shrinkBase;
static bool fillTest = false; // OLED: numbered fills that show whether the glass has pixels outside the kept frame
static uint8_t optRot = 0;

static const Geo OLED_GEOS[] = {
  {"128x64", 128, 64, 0, 0, 63, 0x12},
  {"128x64 on a 132-column controller", 128, 64, 2, 0, 63, 0x12},
  {"72x40 (0.42 inch), window at 28,0, 40 rows scanned", 72, 40, 28, 0, 39, 0x12},
  {"72x40 (0.42 inch), window at 30,0, 40 rows scanned", 72, 40, 30, 0, 39, 0x12},
  {"64x48 (0.66 inch), window at 32,16", 64, 48, 32, 16, 63, 0x12},
  {"128x32 (0.91 inch)", 128, 32, 0, 0, 31, 0x02},
  {"64x32 (0.49 inch), window at 32,0", 64, 32, 32, 0, 31, 0x12},
  {"96x16 (0.69 inch)", 96, 16, 0, 0, 15, 0x02},
  {"88x48 window at 20,16", 88, 48, 20, 16, 63, 0x12},
};
static const Geo TFT_GEOS[] = {
  {"80x160 window at 26,1", 80, 160, 26, 1, 0, 0},
  {"80x160 window at 24,0", 80, 160, 24, 0, 0, 0},
  {"128x160", 128, 160, 0, 0, 0, 0},
  {"128x128 window at 2,1", 128, 128, 2, 1, 0, 0},
  {"135x240 window at 52,40", 135, 240, 52, 40, 0, 0},
  {"240x240", 240, 240, 0, 0, 0, 0},
  {"172x320 window at 34,0", 172, 320, 34, 0, 0, 0},
  {"170x320 window at 35,0", 170, 320, 35, 0, 0, 0},
  {"240x280 window at 0,20", 240, 280, 0, 20, 0, 0},
  {"240x320", 240, 320, 0, 0, 0, 0},
  {"76x284 window at 82,18", 76, 284, 82, 18, 0, 0},
  {"128x128 window at 0,0", 128, 128, 0, 0, 0, 0},
};

// ---------------------------------------------------------------- OLED drawing (hardware I2C)
static uint8_t fb[16][132];
static bool oledUp = false;
static void oSet(int x, int y, bool on) {
  if (x < 0 || y < 0 || x >= oled.ramCols || y >= oled.ramPages * 8) return;
  if (on) fb[y >> 3][x] |= 1 << (y & 7); else fb[y >> 3][x] &= ~(1 << (y & 7));
}
static void oText(int x, int y, const char *s, int scale) {
  for (; *s; s++, x += 6 * scale) {
    const uint8_t *g = glyph(*s);
    if (!g) continue;
    for (int c = 0; c < 5; c++) for (int r = 0; r < 7; r++) if (g[c] & (1 << r))
      for (int a = 0; a < scale; a++) for (int b = 0; b < scale; b++) oSet(x + c * scale + a, y + r * scale + b, true);
  }
}
static void wCmd(std::initializer_list<uint8_t> c) {
  Wire.beginTransmission(oled.addr);
  Wire.write((uint8_t)0x00);
  for (uint8_t b : c) Wire.write(b);
  Wire.endTransmission();
}
static void oledInit() {
  if (!oledUp) { Wire.begin(oled.sda, oled.scl, 400000); oledUp = true; }
  wCmd({0xAE, 0x2E, 0xD5, 0x80, 0xA8, geo.mux, 0xD3, optShift, 0x40}); // 0x2E: stop any scrolling the last firmware left on
  wCmd({0x8D, 0x14});                 // SSD1306 charge pump on
  // 0xAD: on an SH1106 the DC-DC converter (0x8B on). On an SSD1315 the current reference: 0x30 selects the
  // internal one, which the 0.42 inch 72x40 modules need (U8g2 issue 1047). An SSD1306 does not document it.
  wCmd({0xAD, (uint8_t)(oled.ramReadable ? 0x8B : 0x30)});
  wCmd({0x20, 0x02});                 // SSD1306 page addressing. SH1106 has no 0x20 and takes the 0x02 as a column address, set again before every page
  wCmd({(uint8_t)(optFlip ? 0xA0 : 0xA1), (uint8_t)(optFlip ? 0xC0 : 0xC8)});
  wCmd({0xDA, geo.compins, 0x81, 0x7F, 0xD9, 0xF1, 0xDB, 0x20, 0xA4, (uint8_t)(optInvert ? 0xA7 : 0xA6), 0xAF});
}
static void oledFlush() {
  for (int p = 0; p < oled.ramPages; p++) {
    wCmd({(uint8_t)(0xB0 | p), 0x00, 0x10});
    for (int x = 0; x < oled.ramCols; x += 16) {
      Wire.beginTransmission(oled.addr);
      Wire.write((uint8_t)0x40);
      int n = min(16, oled.ramCols - x);
      Wire.write(&fb[p][x], n);
      Wire.endTransmission();
    }
  }
}
static void oledFrame() {
  memset(fb, 0, sizeof(fb));
  int x0 = geo.xoff, y0 = geo.yoff, x1 = geo.xoff + geo.w - 1, y1 = geo.yoff + geo.h - 1;
  for (int x = x0; x <= x1; x++) { oSet(x, y0, true); oSet(x, y1, true); }
  for (int y = y0; y <= y1; y++) { oSet(x0, y, true); oSet(x1, y, true); }
  // a solid 3x3 block in the top-left corner and a 5-pixel tick in the bottom-right: orientation
  for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) oSet(x0 + 2 + a, y0 + 2 + b, true);
  for (int a = 0; a < 5; a++) oSet(x1 - 2 - a, y1 - 2, true);
  // the frame's letter, or during the row-shift tour the shift being shown
  char id[4] = {geoLetter, 0};
  if (shiftTour) snprintf(id, sizeof(id), "%d", optShift);
  int scale = geo.h >= 40 ? 3 : geo.h >= 24 ? 2 : 1;
  oText(x0 + (geo.w - (6 * (int)strlen(id) - 1) * scale) / 2, y0 + (geo.h - 7 * scale) / 2, id, scale);
  if (geo.w >= 60 && geo.h >= 40) {
    char dim[12];
    snprintf(dim, sizeof(dim), "%dX%d", geo.w, geo.h);
    oText(x0 + 8, y1 - 9, dim, 1);
  }
  oledInit();
  oledFlush();
}

// Where the kept frame's first row lies in memory once every row is scanned. With the scan direction
// reversed (0xC8, the default here) row r of memory is driven by row driver N-1-r, N being the multiplex
// ratio, so raising N to the full count moves the glass's window down by the difference. Display offset 0 only.
static int fullScanRow(const Geo &g) {
  return optFlip ? g.yoff : g.yoff + (oled.ramPages * 8 - 1 - g.mux);
}

// Fill test: can the glass show anything outside the kept frame? Every row is scanned, picture not inverted.
//   1 the kept frame's rows only (expect: lit edge to edge)   2 every other row (expect: dark)
//   3 the kept frame's columns only (expect: lit)             4 every other column (expect: dark)
static void oledFill(int step) {
  int rows = oled.ramPages * 8, top = fullScanRow(shrinkBase);
  memset(fb, 0, sizeof(fb));
  for (int y = 0; y < rows; y++) for (int x = 0; x < oled.ramCols; x++) {
    bool inCols = x >= shrinkBase.xoff && x < shrinkBase.xoff + shrinkBase.w;
    bool inRows = y >= top && y < top + shrinkBase.h;
    bool on = step == 1 ? inRows : step == 2 ? !inRows : step == 3 ? inCols : !inCols;
    if (on) fb[y >> 3][x] |= 1 << (y & 7);
  }
  geo = shrinkBase;
  geo.mux = rows - 1;
  bool inv = optInvert;
  optInvert = false;
  oledInit();
  optInvert = inv;
  oledFlush();
}

// ---------------------------------------------------------------- TFT drawing (hardware SPI, write only)
static bool tftUp = false;
static void tCmd(uint8_t c, std::initializer_list<uint8_t> d = {}) {
  if (tft.cs >= 0) digitalWrite(tft.cs, LOW);
  digitalWrite(tft.dc, LOW);
  SPI.transfer(c);
  digitalWrite(tft.dc, HIGH);
  for (uint8_t b : d) SPI.transfer(b);
  if (tft.cs >= 0) digitalWrite(tft.cs, HIGH);
}
static int16_t tW() { return optRot & 1 ? geo.h : geo.w; }
static int16_t tH() { return optRot & 1 ? geo.w : geo.h; }
static void tRect(int x, int y, int w, int h, uint16_t colour) {
  if (w <= 0 || h <= 0) return;
  int xo = optRot & 1 ? geo.yoff : geo.xoff, yo = optRot & 1 ? geo.xoff : geo.yoff;
  int xs = x + xo, xe = x + w - 1 + xo, ys = y + yo, ye = y + h - 1 + yo;
  tCmd(0x2A, {(uint8_t)(xs >> 8), (uint8_t)xs, (uint8_t)(xe >> 8), (uint8_t)xe});
  tCmd(0x2B, {(uint8_t)(ys >> 8), (uint8_t)ys, (uint8_t)(ye >> 8), (uint8_t)ye});
  if (tft.cs >= 0) digitalWrite(tft.cs, LOW);
  digitalWrite(tft.dc, LOW);
  SPI.transfer(0x2C);
  digitalWrite(tft.dc, HIGH);
  static uint8_t line[128];
  for (int i = 0; i < 128; i += 2) { line[i] = colour >> 8; line[i + 1] = colour; }
  long left = (long)w * h * 2;
  while (left > 0) { int n = left > 128 ? 128 : left; SPI.writeBytes(line, n); left -= n; }
  if (tft.cs >= 0) digitalWrite(tft.cs, HIGH);
}
static void tText(int x, int y, const char *s, int scale, uint16_t colour) {
  for (; *s; s++, x += 6 * scale) {
    const uint8_t *g = glyph(*s);
    if (!g) continue;
    for (int c = 0; c < 5; c++) for (int r = 0; r < 7; r++) if (g[c] & (1 << r)) tRect(x + c * scale, y + r * scale, scale, scale, colour);
  }
}
static void tftInit() {
  if (!tftUp) {
    pinMode(tft.dc, OUTPUT);
    if (tft.cs >= 0) { pinMode(tft.cs, OUTPUT); digitalWrite(tft.cs, HIGH); }
    if (tft.rst >= 0) { pinMode(tft.rst, OUTPUT); digitalWrite(tft.rst, LOW); delay(20); digitalWrite(tft.rst, HIGH); delay(150); }
    SPI.begin(tft.clk, -1, tft.sda, -1);
    SPI.beginTransaction(SPISettings(20000000, MSBFIRST, SPI_MODE0));
    tCmd(0x01);
    delay(150);
    tCmd(0x11);
    delay(130);
    tCmd(0x3A, {0x55}); // 16 bits per pixel
    tftUp = true;
  }
  static const uint8_t ROT[4] = {0x00, 0x60, 0xC0, 0xA0};
  tCmd(0x36, {(uint8_t)(ROT[optRot & 3] | (optBgr ? 0x08 : 0x00))});
  tCmd(optInvert ? 0x21 : 0x20);
  tCmd(0x13);
  tCmd(0x29);
}
static void tftFrame() {
  tftInit();
  int w = tW(), h = tH();
  // clear well past the frame, so a frame smaller than the glass shows as a frame on black
  int xo = geo.xoff, yo = geo.yoff;
  geo.xoff = geo.yoff = 0;
  tRect(0, 0, optRot & 1 ? 320 : 240, optRot & 1 ? 240 : 320, 0x0000); // larger panels keep old pixels past this
  geo.xoff = xo; geo.yoff = yo;
  tRect(0, 0, w, 1, 0xFFFF); tRect(0, h - 1, w, 1, 0xFFFF); tRect(0, 0, 1, h, 0xFFFF); tRect(w - 1, 0, 1, h, 0xFFFF);
  int bw = (w - 8) / 3, bh = h >= 100 ? 24 : 12;
  tRect(4, 4, bw, bh, 0xF800); tRect(4 + bw, 4, bw, bh, 0x07E0); tRect(4 + 2 * bw, 4, bw, bh, 0x001F);
  int s = bw >= 20 && bh >= 20 ? 2 : 1;
  tText(4 + (bw - 5 * s) / 2, 4 + (bh - 7 * s) / 2, "R", s, 0xFFFF);
  tText(4 + bw + (bw - 5 * s) / 2, 4 + (bh - 7 * s) / 2, "G", s, 0x0000);
  tText(4 + 2 * bw + (bw - 5 * s) / 2, 4 + (bh - 7 * s) / 2, "B", s, 0xFFFF);
  char id[2] = {geoLetter, 0};
  int big = min(w, h) >= 120 ? 6 : 4;
  tText((w - 5 * big) / 2, (h - 7 * big) / 2, id, big, 0xFFFF);
  char dim[12];
  snprintf(dim, sizeof(dim), "%dX%d", w, h);
  tText(4, h - 12, dim, 1, 0xFFE0);
  tRect(w - 6, h - 6, 4, 4, 0xF81F); // bottom-right marker
}

// ---------------------------------------------------------------- by eye
static bool haveOled() { return oled.found; }
static bool haveTft() { return tft.found; }
static int nGeos() { return haveOled() ? (int)(sizeof(OLED_GEOS) / sizeof(Geo)) : (int)(sizeof(TFT_GEOS) / sizeof(Geo)); }
static int geoIndex = 0;
static bool cycling = true;
static uint32_t lastChange = 0;

static void show() {
  if (haveOled()) oledFrame(); else if (haveTft()) tftFrame();
}
static void pick(int i) {
  geoIndex = (i + nGeos()) % nGeos();
  geo = haveOled() ? OLED_GEOS[geoIndex] : TFT_GEOS[geoIndex];
  geoLetter = 'A' + geoIndex;
  show();
  report("INFO", "frame", "letter=%c \"%s\" w=%d h=%d xoff=%d yoff=%d", geoLetter, geo.name, geo.w, geo.h, geo.xoff, geo.yoff);
  lastChange = millis();
}
static void recipe() {
  if (haveOled()) {
    report("INFO", "recipe", "bus=i2c addr=0x%02X sda=%d scl=%d family=\"%s\" visible=%dx%d window_in_ram=%d,%d multiplex=%d display_offset=%d compins=0x%02X flip=%d invert=%d",
           oled.addr, oled.sda, oled.scl, oled.family, geo.w, geo.h, geo.xoff, geo.yoff, geo.mux + 1, optShift, geo.compins, optFlip, optInvert);
  } else if (haveTft()) {
    report("INFO", "recipe", "bus=spi chip=\"%s\" clk=%d mosi=%d cs=%d dc=%d rst=%d backlight=%d visible=%dx%d offset=%d,%d rotation=%d invert=%d bgr=%d",
           tft.chip, tft.clk, tft.sda, tft.cs, tft.dc, tft.rst, tft.bl, tW(), tH(), geo.xoff, geo.yoff, optRot, optInvert, optBgr);
  } else {
    report("INFO", "recipe", "no display found");
  }
}
static void help() {
  Serial.println(F("keys: n/p next/previous frame   A.. pick a frame by letter   k keep (stop cycling)   c cycle again\n"
                   "      x/X y/Y move the frame left/right, up/down   w/W h/H narrower/wider, shorter/taller\n"
                   "      i invert   f flip (OLED) / g swap red-blue (TFT)   o rotate (TFT)   m toggle OLED row wiring\n"
                   "      d/D shift the OLED rows by one (display offset)   v tour the row shifts, each shown with its number\n"
                   "      u OLED height tour: the kept frame 5 rows taller at each end, all 64 rows scanned, one row less per end per step\n"
                   "      e OLED width tour: the same sideways   z OLED fill test: numbered fills inside and outside the kept frame\n"
                   "      l<pin> drive a pin high, L<pin> low (backlight search)   r run discovery again   ? this help   s print the recipe"));
}

// Hardware buses released and tours stopped, so the pins can be probed again.
static void stopTours() {
  if (shrinkTour || fillTest) { geo = shrinkBase; geoLetter = 'A' + geoIndex; }
  shiftTour = shrinkTour = fillTest = false;
}
static void busesDown() {
  if (oledUp) { Wire.end(); oledUp = false; }
  if (tftUp) { SPI.endTransaction(); SPI.end(); tftUp = false; }
}

static void discover() {
  stopTours();
  busesDown();
  optShift = 0;
  Serial.println();
  report("INFO", "start", "pins=%d search=%d chip=%s rev=%d", NPINS, PROBE_SEARCH, ESP.getChipModel(), ESP.getChipRevision());
  stepPulls();
  stepI2c();
  stepI2cDetails();
  stepOled();
  if (!oled.found) stepTft();
  if (!haveOled() && !haveTft()) { report("FAIL", "display", "nothing answered on I2C 0x3C/0x3D or to an SPI display-ID read"); return; }
  cycling = true;
  pick(0);
  help();
}

void setup() {
  Serial.begin(115200);
  uint32_t t0 = millis();
  while (!Serial && millis() - t0 < 2500) delay(10);
  delay(300);
  discover();
}

// PROBE_AUTOKEYS: keys taken after discovery as if typed. Opening the USB port resets some boards,
// which would otherwise drop a tour started by hand.
#ifdef PROBE_AUTOKEYS
static const char *autoKeys = PROBE_AUTOKEYS;
#else
static const char *autoKeys = "";
#endif
static bool keyFromAuto = false;
static int readNumber() { // the digits after l or L, from wherever that key came
  int v = -1;
  if (keyFromAuto) {
    while (isDigit(*autoKeys)) v = (v < 0 ? 0 : v * 10) + (*autoKeys++ - '0');
    return v;
  }
  delay(30);
  while (Serial.available() && isDigit(Serial.peek())) v = (v < 0 ? 0 : v * 10) + (Serial.read() - '0');
  return v;
}
static const uint32_t DUE = 60000; // lastChange = millis() - DUE makes the next timed step run at once

void loop() {
  if (cycling && (haveOled() || haveTft()) && millis() - lastChange > 4000) pick(geoIndex + 1);
  if (fillTest && haveOled()) {
    // fillPhase even: the step's number in the kept frame for 2 s; odd: the fill for 6 s
    if (millis() - lastChange > (fillPhase & 1 ? 6000u : 2000u)) {
      fillPhase = (fillPhase + 1) & 7;
      int step = fillPhase / 2 + 1;
      if (fillPhase & 1) {
        oledFill(step);
        report("INFO", "fill", "step=%d %s", step, step == 1 ? "the kept frame's rows lit" : step == 2 ? "every other row lit" : step == 3 ? "only the kept frame's columns lit" : "every column except the kept frame's lit");
      } else {
        geo = shrinkBase;
        geoLetter = '0' + step;
        show();
      }
      lastChange = millis();
    }
  }
  if (shrinkTour && haveOled() && millis() - lastChange > 4000) {
    // Step A overshoots by 5 at each end; the first letter whose two edges both show is the
    // largest frame the glass can display on that axis. F is the kept frame. On the height
    // tour an end of the kept frame that already lies on the first or last row of memory stays
    // there (every preset has one: the row scanned as COM0), and only the other end overshoots.
    uint8_t k = shrinkK;
    geo = shrinkBase;
    if (shrinkWide) {
      int x0 = shrinkBase.xoff - 5 + k;                    // kept inside memory, as on the height tour
      int x1 = shrinkBase.xoff + shrinkBase.w - 1 + 5 - k;
      if (x0 < 0) x0 = 0;
      if (x1 > oled.ramCols - 1) x1 = oled.ramCols - 1;
      if (x1 < x0) x1 = x0;                                // a narrow kept frame: never less than one column
      geo.xoff = x0;
      geo.w = x1 - x0 + 1;
      report("INFO", "shrink_width", "letter=%c columns=%d..%d w=%d (kept frame is letter F)", 'A' + k, geo.xoff, geo.xoff + geo.w - 1, geo.w);
    } else {
      int rows = oled.ramPages * 8;
      int y0 = fullScanRow(shrinkBase) - 5 + k; // the kept frame's rows, where they lie with every row scanned
      int y1 = fullScanRow(shrinkBase) + shrinkBase.h - 1 + 5 - k;
      if (y0 < 0) y0 = 0;                // a border drawn outside memory would simply be missing,
      if (y1 > rows - 1) y1 = rows - 1;  // and "both edges show" could then never be true before F
      if (y1 < y0) y1 = y0;              // a short kept frame: never less than one row
      geo.yoff = y0;
      geo.h = y1 - y0 + 1;
      geo.mux = rows - 1;
      report("INFO", "shrink_height", "letter=%c rows=%d..%d h=%d multiplex=%d (kept frame is letter F)", 'A' + k, geo.yoff, geo.yoff + geo.h - 1, geo.h, geo.mux + 1);
    }
    geoLetter = 'A' + k;
    show();
    shrinkK = (k + 1) % 10;
    lastChange = millis();
  }
  if (shiftTour && haveOled() && millis() - lastChange > 4000) {
    // a few rows down, then a few rows the other way (the offset wraps at 64); 7 and 57 are left out
    static const uint8_t TOUR[] = {0, 1, 2, 3, 4, 5, 6, 8, 63, 62, 61, 60, 59, 58, 56};
    optShift = TOUR[shiftAt % sizeof(TOUR)];
    shiftAt = (shiftAt + 1) % sizeof(TOUR);
    show();
    report("INFO", "row_shift", "showing=%d", optShift);
    lastChange = millis();
  }
  char c;
  if (Serial.available()) { c = Serial.read(); keyFromAuto = false; }
  else if (*autoKeys) { c = *autoKeys++; keyFromAuto = true; }
  else { delay(10); return; }
  if (c == '\r' || c == '\n' || c == ' ') return;
  bool redraw = true;
  if (c == 'r') { discover(); return; }
  if (c == '?') { help(); return; }
  if (c == 's') { // the kept frame, also while a tour has the picture
    Geo shown = geo;
    if (shrinkTour || fillTest) geo = shrinkBase;
    recipe();
    geo = shown;
    return;
  }
#if defined(PROBE_SPI_SETS) && defined(PROBE_TFT_RST)
  if (c == 'T') { // no ID answer, but the pins are believed known: draw anyway and let a person judge
    stopTours();
    busesDown();
    memset(&oled, 0, sizeof(oled));
    memset(&tft, 0, sizeof(tft));
    tft.found = true; tft.clk = SPI_SETS[0]; tft.sda = SPI_SETS[1]; tft.cs = SPI_SETS[2]; tft.dc = SPI_SETS[3];
    tft.rst = PROBE_TFT_RST; tft.bl = -1; tft.chip = "not identified (drawn blind on the given pins)";
    cycling = true;
    pick(0);
    return;
  }
#endif
  if (c == 'l' || c == 'L') {
    int p = readNumber();
    bool known = false;
    for (int i = 0; i < NPINS; i++) known |= PINS[i] == p;
#ifdef PROBE_SPI_SPARE
    for (int8_t q : SPI_SPARE) known |= q == p;
#endif
    if (!known || inputOnly(p)) { report("INFO", "pin", "%d is not a candidate pin", p); return; }
    // taking a bus pin away from Wire or SPI would silence the display until a rediscovery
    bool bus = (haveOled() && (p == oled.sda || p == oled.scl))
            || (haveTft() && (p == tft.clk || p == tft.sda || p == tft.cs || p == tft.dc || p == tft.rst));
#ifdef PROBE_TFT_RST
    bus = bus || p == PROBE_TFT_RST; // the reset pin named in the build, found by the search or not
#endif
    if (bus) { report("INFO", "pin", "gpio%d is one of the display's own pins; not driven", p); return; }
    pinMode(p, OUTPUT);
    digitalWrite(p, c == 'l');
    if (haveTft()) tft.bl = p;
    report("INFO", "pin", "gpio%d driven %s", p, c == 'l' ? "high" : "low");
    return;
  }
  if (!haveOled() && !haveTft()) return;
  cycling = false;
  if (c == 'v' || c == 'u' || c == 'e' || c == 'z') {
    if (!haveOled()) return;
    stopTours();
    if (c != 'v' && c != 'e' && optShift != 0) { report("INFO", "tour", "the height tour and the fill test need display offset 0 (now %d): press D or d until it is", optShift); return; }
    shrinkBase = geo;
    shiftTour = c == 'v';
    shrinkTour = c == 'u' || c == 'e';
    shrinkWide = c == 'e';
    fillTest = c == 'z';
    shrinkK = 0; fillPhase = 7; shiftAt = 0;
    lastChange = millis() - DUE;
    return;
  }
  stopTours();
  switch (c) {
    case 'n': pick(geoIndex + 1); return;
    case 'p': pick(geoIndex - 1); return;
    case 'c': cycling = true; lastChange = millis() - DUE; return;
    case 'k': break;
    case 'x': geo.xoff--; break;
    case 'X': geo.xoff++; break;
    case 'y': geo.yoff--; break;
    case 'Y': geo.yoff++; break;
    case 'w': geo.w--; break;
    case 'W': geo.w++; break;
    case 'h': geo.h--; break;
    case 'H': geo.h++; break;
    case 'd': optShift = (optShift + 1) & 63; break;
    case 'D': optShift = (optShift + 63) & 63; break;
    case 'i': optInvert = !optInvert; break;
    case 'f': optFlip = !optFlip; break;
    case 'g': optBgr = !optBgr; break;
    case 'o': optRot = (optRot + 1) & 3; break;
    case 'm': geo.compins = geo.compins == 0x12 ? 0x02 : 0x12; break;
    default:
      if (c >= 'A' && c < 'A' + nGeos()) { pick(c - 'A'); cycling = false; return; }
      redraw = false;
  }
  if (geo.xoff < 0) geo.xoff = 0;
  if (geo.yoff < 0) geo.yoff = 0;
  if (geo.w < 8) geo.w = 8;
  if (geo.h < 8) geo.h = 8;
  if (haveOled() && geo.yoff > geo.mux + 1 - 8) geo.yoff = geo.mux + 1 - 8; // keep 8 scanned rows for the frame
  if (haveOled() && geo.yoff + geo.h > geo.mux + 1) { // rows past the scanned ones cannot light
    geo.h = geo.mux + 1 - geo.yoff;
    report("INFO", "limit", "this frame scans %d rows: pick a taller frame to go further", geo.mux + 1);
  }
  if (redraw) { show(); recipe(); }
}
