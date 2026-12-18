// Battery run test for the LilyGO T18 V3.0. Unplugging USB removes the serial port, so the board
// reports in two other ways: a record in flash every 10 s, and the same numbers in its Bluetooth LE
// name ("T18 b<boot> <uptime>s <battery>mV B|W"). It joins no network and stores no
// settings of its own; the radio drivers may add their own NVS entries (see the README).
//
// Load: minutes 0 to 5 of every ten Bluetooth only (B), minutes 5 to 10 with back-to-back active
// Wi-Fi scans as well (W).
// Serial, 115200: 'd' prints the log, the word ERASE erases it. Opening the port resets the board.
#include <Arduino.h>
#include <WiFi.h>
#include <BLEDevice.h>
#include <esp_partition.h>
#include <esp_rom_crc.h>
#include <esp_system.h>

static const int PIN_VBAT = 35;            // battery through a divider, taken to be by two (not checked with a meter)
static const uint32_t PERIOD_MS = 10000;
static const uint32_t CYCLE_S = 600, WIFI_FROM_S = 300;
static const uint32_t CUTOFF_MV = 3100, CUTOFF_FLOOR_MV = 2000;  // below the floor it is not a battery reading
static const int CUTOFF_COUNT = 3;

enum : uint8_t { F_WIFI = 1, F_BOOT = 2, F_CUTOFF = 4 };
struct __attribute__((packed)) Rec {
  uint16_t magic, boot;
  uint32_t uptimeS;
  uint16_t minMv, meanMv, maxMv;           // battery, already doubled
  uint8_t reset, flags;
  uint16_t scans, samples;
  uint32_t heap, spare, crc;
};
static_assert(sizeof(Rec) == 32, "a record is 32 bytes, 128 to a sector");
static const uint16_t MAGIC = 0x1865;

static const esp_partition_t *part;
static uint32_t nextRec, capacity;
static uint16_t bootNo = 1, scans;
static uint32_t vMin = UINT32_MAX, vMax, vSum, vN;
static BLEAdvertising *adv;

static uint32_t crcOf(const Rec &r) { return esp_rom_crc32_le(0, (const uint8_t *)&r, sizeof(Rec) - 4); }
static bool blank(const Rec &r) {
  const uint8_t *p = (const uint8_t *)&r;
  for (size_t i = 0; i < sizeof r; i++) if (p[i] != 0xFF) return false;
  return true;
}

static void eraseLog() {
  Serial.printf("BATTEST/1 INFO erasing the log: %s\n", esp_err_to_name(esp_partition_erase_range(part, 0, part->size)));
  nextRec = 0;
}

// Continue an earlier log, or erase the partition when it holds something else.
static void openLog() {
  part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_SPIFFS, nullptr);
  if (!part) { Serial.println("BATTEST/1 FAIL no log partition"); return; }
  capacity = part->size / sizeof(Rec);
  static Rec buf[128];
  bool ours = false, foreign = false;
  nextRec = 0;                             // one past the last record that is not blank
  for (uint32_t i = 0; i < capacity; i += 128) {
    if (esp_partition_read(part, i * sizeof(Rec), buf, sizeof buf) != ESP_OK) { Serial.println("BATTEST/1 FAIL log read"); part = nullptr; return; }
    for (int k = 0; k < 128; k++) {
      if (blank(buf[k])) continue;
      nextRec = i + k + 1;
      if (buf[k].magic == MAGIC && buf[k].crc == crcOf(buf[k])) { ours = true; bootNo = buf[k].boot + 1; }
      else if (i + k == 0) foreign = true; // a record cut short by a power loss can only follow good ones
    }
  }
  if (foreign || (nextRec && !ours)) { eraseLog(); bootNo = 1; }
}

static void append(uint8_t flags) {
  if (!part || nextRec >= capacity) return;
  Rec r = {};
  r.magic = MAGIC; r.boot = bootNo; r.uptimeS = millis() / 1000;
  r.minMv = vN ? vMin : 0; r.meanMv = vN ? vSum / vN : 0; r.maxMv = vMax;
  r.reset = esp_reset_reason(); r.flags = flags; r.scans = scans;
  r.samples = vN; r.heap = ESP.getFreeHeap(); r.crc = crcOf(r);
  esp_err_t e = esp_partition_write(part, nextRec * sizeof(Rec), &r, sizeof r);
  nextRec++;
  if (e != ESP_OK) Serial.printf("BATTEST/1 FAIL log write %s\n", esp_err_to_name(e));
}

static void dump() {
  Serial.println("BATTEST/1 LOG rec,boot,uptime_s,min_mv,mean_mv,max_mv,reset,flags,scans,samples,heap");
  uint32_t bad = 0;
  for (uint32_t i = 0; part && i < nextRec; i++) {
    Rec r;
    esp_partition_read(part, i * sizeof r, &r, sizeof r);
    if (r.magic != MAGIC || r.crc != crcOf(r)) { bad++; continue; }
    Serial.printf("R,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u\n", (unsigned)i, r.boot, (unsigned)r.uptimeS, r.minMv, r.meanMv,
                  r.maxMv, r.reset, r.flags, r.scans, r.samples, (unsigned)r.heap);
  }
  Serial.printf("BATTEST/1 END records=%u bad=%u capacity=%u\n", (unsigned)nextRec, (unsigned)bad, (unsigned)capacity);
}

static void advertise(uint32_t mv, bool wifi) {
  char name[27];                           // 31 bytes, less 3 for the flags and 2 for the name's header
  snprintf(name, sizeof name, "T18 b%u %us %umV %c", bootNo, (unsigned)(millis() / 1000), (unsigned)mv, wifi ? 'W' : 'B');
  BLEAdvertisementData d;
  d.setFlags(0x06);                        // general discoverable, no Classic
  d.setName(name);
  adv->stop();
  adv->setAdvertisementData(d);
  BLEAdvertisementData r;                  // without this the library answers scans with the plain name "T18",
  r.setName(name);                         // and that is the name the Mac then shows
  adv->setScanResponseData(r);
  adv->start();
}

static void sample() {
  uint32_t mv = 2 * analogReadMilliVolts(PIN_VBAT);
  vMin = min(vMin, mv); vMax = max(vMax, mv); vSum += mv; vN++;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  openLog();
  Serial.printf("BATTEST/1 INFO boot=%u reset_reason=%d log_next=%u capacity=%u\n", bootNo, esp_reset_reason(), (unsigned)nextRec, (unsigned)capacity);
  for (int i = 0; i < 20; i++) { sample(); delay(5); }
  append(F_BOOT);                          // before any radio: a reset caused by a radio starting still leaves this record
  WiFi.persistent(false);                  // no Wi-Fi settings written by this sketch; the driver still opens NVS
  BLEDevice::init("T18");
  adv = BLEDevice::getAdvertising();
  advertise(vSum / vN, false);
  vMin = UINT32_MAX; vMax = vSum = vN = 0;
}

void loop() {
  static uint32_t lastSample, lastRec; static bool wifiOn; static int low;
  uint32_t now = millis();
  while (Serial.available()) {
    // The log is the evidence, and plugging the bridge in and out can put stray bytes on the line:
    // erasing takes the five letters ERASE in a row, not one character.
    static const char WORD[] = "ERASE"; static uint8_t got;
    int c = Serial.read();
    got = c == WORD[got] ? got + 1 : (c == WORD[0] ? 1 : 0);
    if (c == 'd') dump();
    else if (c == 'e') Serial.println("BATTEST/1 INFO to erase the log type ERASE in capitals");
    if (got == sizeof WORD - 1) { got = 0; if (part) eraseLog(); }
  }

  bool want = (now / 1000) % CYCLE_S >= WIFI_FROM_S;
  if (want && !wifiOn) { WiFi.mode(WIFI_STA); WiFi.scanNetworks(true); wifiOn = true; }
  if (!want && wifiOn) { WiFi.scanDelete(); WiFi.mode(WIFI_OFF); wifiOn = false; }
  if (wifiOn && WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
    if (WiFi.scanComplete() >= 0) scans++;
    WiFi.scanDelete();
    WiFi.scanNetworks(true);
  }

  if (now - lastSample >= 20) { lastSample = now; sample(); }
  if (now - lastRec >= PERIOD_MS && vN) {
    lastRec = now;
    uint32_t mean = vSum / vN;
    low = mean < CUTOFF_MV && mean > CUTOFF_FLOOR_MV ? low + 1 : 0;
    bool cut = low >= CUTOFF_COUNT;
    append((wifiOn ? F_WIFI : 0) | (cut ? F_CUTOFF : 0));
    Serial.printf("BATTEST/1 INFO boot=%u uptime_s=%u vbat_mv=%u/%u/%u wifi=%d scans=%u records=%u\n", bootNo, (unsigned)(now / 1000),
                  (unsigned)vMin, (unsigned)mean, (unsigned)vMax, wifiOn, scans, (unsigned)nextRec);
    advertise(mean, wifiOn);
    vMin = UINT32_MAX; vMax = vSum = vN = 0;
    if (cut) {                             // do not run the cell flat: the board's own cut-off is not established
      Serial.println("BATTEST/1 INFO battery low, sleeping until reset"); Serial.flush();
      esp_deep_sleep_start();
    }
  }
  delay(2);
}
