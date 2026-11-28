// Dual-band WiFi scan: several passes on 2.4 GHz only, then on 5 GHz only, averaged per access
// point and summarised per frequency range. Meant for comparing antennas: run it, change the
// antenna, run it again in the same place, and compare the per-range lines.
//
// Output lines start with "C5SCAN/1". The finished report is repeated every 10 s so the host need
// not be listening during the scan. Press BOOT to scan again.
#include <Arduino.h>
#include <WiFi.h>
#include <esp_wifi.h>

static const int PIN_BOOT = 28;   // BOOT button, external 10 k pull-up (board schematic)
static const int PIN_LED  = 23;   // user LED, lit when low (board schematic)
static const int PASSES   = 5;
static const uint32_t DWELL_MS = 200;   // per channel; longer than a 102 ms beacon interval

struct Ap {
  uint8_t bssid[6];
  char ssid[33];
  uint8_t channel;
  int seen;
  long sum;
  int best;
};
static const int MAX_AP = 160;
static Ap s_ap[MAX_AP];
static int s_n;
static int s_dropped;
static String s_report;

struct Range { const char *name; int lo, hi; };
static const Range RANGES[] = {
  {"2.4GHz ch1-14      2412-2484MHz", 1, 14},
  {"5GHz U-NII-1 36-48  5180-5240MHz", 36, 48},
  {"5GHz U-NII-2A 52-64 5260-5320MHz", 52, 64},
  {"5GHz U-NII-2C 100-144 5500-5720MHz", 100, 144},
  {"5GHz U-NII-3 149-177 5745-5885MHz", 149, 177},
};
static const int NRANGES = sizeof RANGES / sizeof RANGES[0];
static int s_scan_fail[2];

static void add(int i)
{
  const uint8_t *b = WiFi.BSSID(i);
  if (!b) return;
  for (int k = 0; k < s_n; k++) {
    if (!memcmp(s_ap[k].bssid, b, 6)) {
      int r = WiFi.RSSI(i);
      s_ap[k].seen++;
      s_ap[k].sum += r;
      if (r > s_ap[k].best) s_ap[k].best = r;
      return;
    }
  }
  if (s_n >= MAX_AP) { s_dropped++; return; }
  Ap &a = s_ap[s_n++];
  memcpy(a.bssid, b, 6);
  strlcpy(a.ssid, WiFi.SSID(i).c_str(), sizeof a.ssid);
  a.channel = WiFi.channel(i);
  a.seen = 1;
  a.sum = a.best = WiFi.RSSI(i);
}

static void line(const char *fmt, ...)
{
  char buf[200];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof buf, fmt, ap);
  va_end(ap);
  Serial.println(buf);
  s_report += buf;
  s_report += '\n';
}

static void run()
{
  s_n = s_dropped = 0;
  s_scan_fail[0] = s_scan_fail[1] = 0;
  s_report = "";
  digitalWrite(PIN_LED, LOW);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  wifi_country_t c = {};
  esp_wifi_get_country(&c);
  line("C5SCAN/1 INFO chip=%s rev=v%d.%d country=%c%c passes=%d dwell_ms=%u",
       ESP.getChipModel(), ESP.getChipRevision() / 100, ESP.getChipRevision() % 100,
       c.cc[0], c.cc[1], PASSES, (unsigned)DWELL_MS);

  const wifi_band_mode_t bands[2] = {WIFI_BAND_MODE_2G_ONLY, WIFI_BAND_MODE_5G_ONLY};
  for (int p = 0; p < PASSES; p++) {
    for (int b = 0; b < 2; b++) {
      if (!WiFi.setBandMode(bands[b])) { s_scan_fail[b]++; continue; }
      uint32_t t0 = millis();
      int n = WiFi.scanNetworks(false, true, false, DWELL_MS);   // blocking, include hidden, active
      if (n < 0) { s_scan_fail[b]++; n = 0; }
      for (int i = 0; i < n; i++) add(i);
      Serial.printf("C5SCAN/1 PASS n=%d band=%s found=%d ms=%u\n", p + 1, b ? "5G" : "2.4G", n,
                    (unsigned)(millis() - t0));
      WiFi.scanDelete();
    }
  }
  WiFi.setBandMode(WIFI_BAND_MODE_AUTO);

  // strongest first
  for (int i = 0; i < s_n; i++)
    for (int j = i + 1; j < s_n; j++)
      if (s_ap[j].sum * s_ap[i].seen > s_ap[i].sum * s_ap[j].seen) { Ap t = s_ap[i]; s_ap[i] = s_ap[j]; s_ap[j] = t; }

  for (int r = 0; r < NRANGES; r++) {
    int cnt = 0, top = -200; long tot = 0; int seen = 0;
    for (int i = 0; i < s_n; i++) {
      if (s_ap[i].channel < RANGES[r].lo || s_ap[i].channel > RANGES[r].hi) continue;
      int avg = s_ap[i].sum / s_ap[i].seen;
      cnt++; tot += avg; seen += s_ap[i].seen;
      if (avg > top) top = avg;
    }
    if (cnt) line("C5SCAN/1 RANGE %-36s aps=%d strongest_avg=%d mean_avg=%ld detections=%d/%d",
                  RANGES[r].name, cnt, top, tot / cnt, seen, cnt * PASSES);
    else     line("C5SCAN/1 RANGE %-36s aps=0", RANGES[r].name);
  }
  for (int i = 0; i < s_n; i++) {
    const Ap &a = s_ap[i];
    line("C5SCAN/1 AP ch=%-3d avg=%-4ld best=%-4d seen=%d/%d bssid=%02x:%02x:%02x:%02x:%02x:%02x ssid=\"%s\"",
         a.channel, a.sum / a.seen, a.best, a.seen, PASSES,
         a.bssid[0], a.bssid[1], a.bssid[2], a.bssid[3], a.bssid[4], a.bssid[5], a.ssid);
  }
  line("C5SCAN/1 DONE aps=%d dropped=%d scan_fail_2g=%d scan_fail_5g=%d", s_n, s_dropped,
       s_scan_fail[0], s_scan_fail[1]);
  digitalWrite(PIN_LED, HIGH);
}

void setup()
{
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  delay(1500);   // let the USB host open the port
  run();
}

void loop()
{
  static uint32_t last;
  if (digitalRead(PIN_BOOT) == LOW) {
    while (digitalRead(PIN_BOOT) == LOW) delay(20);
    Serial.println("C5SCAN/1 INFO boot_button pressed: scanning again");
    run();
    last = millis();
  }
  if (millis() - last >= 10000) {
    last = millis();
    Serial.printf("\nC5SCAN/1 REPORT uptime_s=%u (press BOOT to scan again)\n%s", (unsigned)(millis() / 1000),
                  s_report.c_str());
  }
  delay(20);
}
