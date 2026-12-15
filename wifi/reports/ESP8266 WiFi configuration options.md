# ESP8266 WiFi configuration options: what three firmwares chose, and what the core actually does

This note is the ESP8266 companion to the [ESP32 WiFi guide](ESP32%20WiFi%20best%20practices.md). It analyses the station-side options an ESP8266 Arduino sketch can set, what each one does in the pinned core, and how three real firmwares for the same hardware (the GeekMagic SmallTV Ultra, an ESP-12 module with a 240x240 panel and no USB serial) chose them: a private field project (a meeting-countdown firmware, called "the ESP8266 firmware" below), the vendor's stock firmware (recovered by disassembling the shipped binary), and the OpenGeekMagic community firmware. A private ESP32 field project built on the ESP32 guide ("the ESP32 project") is the contrast case. A third private project, a sensor logger on a D1 Mini, supplies one case: services that never started because the network came up late. The main field event in this note is a first flash that stranded a device because the compiled SSID was not in range and the sketch had no fallback; the reference implementation at the end is the fix.

The short version: on core 3.1.2 the dangerous defaults of the 2.x era are gone (`persistent` is now false, WiFi is off until the sketch asks for it), but the SDK still leaves modem sleep on, `WiFi.begin()` still silently accepts any SSID string, and nothing in the core will ever fall back to the credentials already stored in flash or open an access point for you. A device without USB must do those three things itself.

## How to read this note

Every non-obvious claim carries a tag:

- **(b) core does.** Verified by reading the ESP8266 Arduino core source at version **3.1.2** (`ARDUINO_ESP8266_GIT_VER 0x210897ef`, `cores/esp8266/core_version.h`), as installed by PlatformIO `framework-arduinoespressif8266 3.30102.0` with platform `espressif8266 4.2.1`. The default SDK for that core is `NONOSDK22x_190703` (`platform.txt:52`). Line numbers refer to `libraries/ESP8266WiFi/src/` unless stated.
- **(r) reverse-engineered.** Read from the vendor's stock firmware for the SmallTV Ultra, `FW-Smalltv-Ultra-V9.0.50.bin` (MD5 `a5fe50093ada3c2637225bbf306a62c3`, published 2026-04 on the vendor's GitHub), by string extraction and Xtensa disassembly. Strings show what the firmware contains, not necessarily what it calls at runtime, and the note says which.
- **(p) project source.** Read from the three private field projects' sources, or from OpenGeekMagic (`config.h`, `OpenGeekMagic.ino`).
- **(h) hardware or vendor documentation.** Espressif's ESP8266 datasheet and NONOS SDK API guide.
- **(f) field.** The one first-flash incident described below, and the deployment of one fix on the sensor logger. Nothing else in this note is hardware-tested; the reference sketch compiles but has not run on a board.
- **(i) inference.** A conclusion or recommendation drawn in this note from the above.

Claims marked **unverified** are leads, not facts.

## Option-by-option: what the core does

### `WiFi.persistent(bool)`: default is now false

**(b)** `_persistent` is initialised to `false` (`ESP8266WiFiGeneric.cpp:88`), and the setter only stores the flag (`:398-400`). The flag decides, at every later call, whether the SDK writes to flash or to RAM: `mode()` picks `wifi_set_opmode` or `wifi_set_opmode_current` (`:439-443`), `begin()` picks `wifi_station_set_config` or `_current` (`ESP8266WiFiSTA.cpp:198-202`), and `disconnect(wifioff, eraseCredentials)` does the same when it blanks the stored SSID and password (`:385-389`).

**(b)** The legacy behaviour is one link-time call away: calling `enableWiFiAtBootTime()` anywhere in the sketch swaps in a `__disableWiFiAtBootTime()` that sets `persistent(true)` before C++ constructors run (`enable_wifi_at_boot_time.cpp`). Sketches ported from core 2.x that call it get flash writes back.

**(b)** `begin()` compares the new station config with the stored one (`wifi_station_get_config_default` when persistent, else the current one) and skips the SDK write when nothing changed (`ESP8266WiFiSTA.cpp:184-205`). So even with `persistent(true)`, a sketch that calls `begin()` with the same credentials every boot does not wear flash. The wear risk in 2.x came from sketches that cycled modes or credentials.

**Choice.** All three ESP8266 firmwares examined keep the default or set it to false: the ESP8266 firmware calls `WiFi.persistent(false)` before `mode()` **(p)**; the ESP32 project does the same on ESP32 **(p)**; the stock firmware's behaviour here is **unverified** (the SDK calls are not symbolised in the binary). Leave it false. The one argument for `true` is the next section.

### The credentials already in flash: `WiFi.begin()` with no arguments

**(b)** The no-argument `begin()` enables station mode, calls `wifi_station_connect()`, starts DHCP and returns `status()` (`ESP8266WiFiSTA.cpp:236-251`). It connects with whatever station config the SDK *currently* holds. At boot that is the config saved in the SDK's system-parameter sectors at the top of flash, which survive a sketch update through the web updater or OTA because neither touches them.

**(b) The trap: the current config is not the saved config once the sketch has called `begin(ssid, pass)`.** With `persistent(false)` that call writes the compiled SSID into the SDK's current config with `wifi_station_set_config_current()` (`ESP8266WiFiSTA.cpp:198-202`); the saved copy in flash is untouched, but a later bare `begin()` reconnects with the current config, so it retries the compiled network and never reaches the saved one. There are two correct orders: try the saved credentials *first*, or read them before the first `begin(ssid, pass)` with `wifi_station_get_config_default(&conf)` (`user_interface.h`) and pass them to `begin(ssid, pass)` yourself later. The `ssid` and `password` fields are 32 and 64 bytes and are not NUL-terminated when full; copy them into 33/65-byte buffers, and skip the stage when `ssid[0]` is 0.

**(f) Do not assume the previous firmware used the SDK store.** A full flash dump of a SmallTV Ultra running the stock firmware, taken over the air before it was replaced, has the configured SSID in two places in the firmware's own LittleFS (its `config.json`, keys `a` and `p`) and nowhere in the SDK's parameter sectors. The stock firmware runs its captive portal (`/wifisave`, soft-AP `SmallTV-Ultra`) and connects with `begin(ssid, pass)` from its own file; it never asks the SDK to persist anything. So on a unit converted from that firmware the stored-credentials stage finds nothing, and a replacement sketch that wants the stage to mean something has to fill the SDK sectors itself: a small form on the recovery access point, saved with `persistent(true)` around one `begin(ssid, pass)`, then `persistent(false)` again. That store is independent of the sketch's flash layout and survives reflashes, which a file in the sketch's own filesystem does not when layouts differ. One more caveat: the SDK sectors sit at the end of the *declared* flash size, so the sketch must be built for the same flash size as the chip (4 MB here). The ESP8266 firmware's first build had no stored-credentials stage at all, and the consequence is the incident below.

**Caveat (unverified on hardware).** Whether the SDK loads the saved config when core 3.x boots with WiFi disabled has not been bench-tested here. The ESP32 equivalent is well known to work; test it on an ESP8266 before relying on it as the only fallback.

### `WiFi.mode()`: asynchronous, and it wakes the modem

**(b)** `mode()` rejects anything but `WIFI_OFF`, `WIFI_STA`, `WIFI_AP` and `WIFI_AP_STA` (`ESP8266WiFiGeneric.cpp:414-418`), returns early when the mode is already set (`:420-426`), wakes the modem from forced sleep if needed (`:430-435`), and then waits up to 1 s, polling every 100 ms, for the SDK to report the new mode, but only when called from the sketch context (`:452-461`). From a callback it returns without waiting. It also saves and restores the station hostname across the modem wake-up (`:428-431`, `:463-464`), which is why a hostname set before `mode()` survives.

### `WiFi.begin(ssid, pass, channel, bssid, connect)`

**(b)** Hard limits: SSID 1 to 32 bytes, else `WL_CONNECT_FAILED`; passphrase at most 64 bytes, else `WL_WRONG_PASSWORD`; a 64-byte passphrase is treated as a raw PSK and copied without a terminator (`ESP8266WiFiSTA.cpp:140-166`). The authentication threshold is `AUTH_OPEN` for an empty passphrase, `AUTH_WEP` only if `enableInsecureWEP(true)` was called, otherwise `AUTH_WPA_PSK` (`:152`); `open_and_wep_mode_disable` is set accordingly, but only when built for NONOS SDK 3.0 or later (`:169-171`), so not on the default SDK. There is no WPA3 in this SDK, and the radio is 2.4 GHz 802.11b/g/n only **(h)**. A WPA3-only or 5 GHz-only SSID can never be joined, and the core gives no specific error for it: the status just stays `WL_DISCONNECTED` or `WL_NO_SSID_AVAIL`.

**(b)** The `conf.channel` field and `all_channel_scan` are only compiled in for NONOS SDK 3.0.2 or later (`:172-175`), but `wifi_set_channel(channel)` is called on every SDK for channels 1 to 13 (`:213-215`), so the `channel` argument is not a no-op on the default `NONOSDK22x_190703` build: it sets the radio channel after the connect request. The `bssid` argument works on every SDK (`:177-182`). `begin()` does not wait for the connection, but it is not instant either: it calls `enableSTA()`, which goes through `mode()`, and that can wait up to 1 s when the mode has to change (`ESP8266WiFiGeneric.cpp:452-461`).

**(b)** `begin()` does not check that the SSID exists. A typo, a hidden network or a network out of range all look identical from the sketch: `status()` never reaches `WL_CONNECTED`.

### `WiFi.config()`: argument order is auto-detected

**(b)** The ESP order is `(ip, gateway, subnet, dns1, dns2)` and the Arduino order is `(ip, dns, gateway, subnet)`; the core detects which one it was given by looking at which arguments are zero (`ESP8266WiFiSTA.cpp:286-300`). Passing all zeros returns the station to DHCP (`:289-296`). A static IP stops the DHCP client and triggers an lwIP address change if an address had already been assigned (`:314-336`). `_useStaticIp` defaults to false (`:120`).

**(r)** The stock Ultra firmware offers a static-IP option: the strings `check your static ip!` and `dhcp client start...` are both present. OpenGeekMagic hard-codes its soft-AP address to the address most home routers use as their LAN gateway **(p)** (`OpenGeekMagic.ino:50`); a portal client that keeps its home route will go to the router, not the device. Use the SDK's default soft-AP subnet (`192.168.4.1`) or something unlikely to collide.

### `setAutoReconnect()`, `setAutoConnect()`, `reconnect()`

**(b)** `setAutoReconnect(bool)` is a straight call to `wifi_station_set_reconnect_policy` (`ESP8266WiFiSTA.cpp:443-445`): with it on, the SDK keeps re-associating after a beacon loss or deauthentication. `setAutoConnect(bool)` is the different, older flag `wifi_station_set_auto_connect` (`:421-427`), which tells the SDK whether to connect at power-up from saved credentials; it writes flash, and on core 3.x, where WiFi starts disabled, it is mostly irrelevant. `reconnect()` is `disconnect` then `connect` on the station interface (`:346-353`).

**(b)** The core's event callback contains a workaround for a 2020 SDK bug: on `EVENT_STAMODE_DISCONNECTED`, if the reconnect policy is off and the SDK still reports `STATION_GOT_IP`, the core forcibly stops the station connection manager (`ESP8266WiFiGeneric.cpp:231-240`, referencing issue 7432). It also reconnects if the access point's auth mode drops from encrypted to open, a downgrade-attack guard for CVE-2020-12638 (`:241-250`).

**Choice.** The ESP8266 firmware leaves the SDK reconnect on and adds a 10-minute no-WiFi restart **(p)**. The ESP32 project turns it off and owns the retry timer in `loop()`, the ESP32 guide's Practice 4 **(p)**. On the ESP8266 the SDK's policy is simpler and has no reason whitelist like the ESP32 core, so leaving it on is reasonable; what it cannot do is change SSID, which is what the fallback stages in the reference implementation are for.

### `status()` and `waitForConnectResult()`

**(b)** `status()` maps the SDK's connect status: `STATION_GOT_IP` is the only value that returns `WL_CONNECTED`; `NO_AP_FOUND`, `CONNECT_FAIL`, `WRONG_PASSWORD` and `IDLE` map to their `WL_` equivalents, everything else to `WL_DISCONNECTED` (`ESP8266WiFiSTA.cpp:555-572`). `waitForConnectResult(timeout)` blocks, yielding, until the status leaves `WL_DISCONNECTED` or the timeout (default 60 s) passes, and returns `-1` on timeout (`:460-474`).

### Events: subscriptions expire when the handle dies

**(b)** The subscription functions (`onStationModeGotIP`, `onStationModeDisconnected`, `onStationModeConnected`, `onStationModeAuthModeChanged`, `onStationModeDHCPTimeout`, and the soft-AP ones) each return a `WiFiEventHandler`, a `std::shared_ptr` (`ESP8266WiFiGeneric.h:45`, `:74-81`). The dispatcher removes any handler whose `shared_ptr` is unique and allowed to expire (`ESP8266WiFiGeneric.cpp:251-256`). A handle stored in a local variable in `setup()` therefore unsubscribes on the next event. Keep the handles in globals or statics.

**(b)** Handlers run from the SDK's event callback, not from `loop()` (`:226`). Set flags, print a line, nothing slower.

### Sleep: the SDK default is modem sleep

**(h)** The NONOS SDK defaults to modem sleep, in which the radio turns off between DTIM beacons; the ping latency and jitter this adds to an idle ESP8266 is the usual first symptom. **(b)** `setSleepMode(type, listenInterval)` wraps `wifi_set_sleep_type` (`ESP8266WiFiGeneric.cpp:344`); the `listenInterval` argument (1 to 10 beacons, maximum sleep level) only compiles for NONOS SDK 3.0 or later (`:309-342`), so on the default SDK it is ignored. `forceSleepBegin()` turns the modem off entirely and ends with its own `delay(10)`, without which, as the core's comment says, no power saving happens (`:523-549`); do not add a second one. `shutdown(WiFiState&)` and `resumeFromShutdown()` exist for saving the association (channel, BSSID, IP) across deep sleep for a fast reconnect (`ESP8266WiFiGeneric.h:144-146`); their behaviour is **unverified** here.

**Choice.** None of the three ESP8266 firmwares sets the sleep mode explicitly **(p)**, so all run with modem sleep on. The stock binary contains the SDK strings `sleep enable` and `sleep disable` **(r)**, which only prove the SDK code is linked in, not that the firmware calls it. The ESP32 project calls `WiFi.setSleep(false)` with the comment "mains powered: no modem sleep" **(p)**. A mains-powered ESP8266 that serves OTA and mDNS should do the same with `WiFi.setSleepMode(WIFI_NONE_SLEEP)`.

### PHY mode, output power, hostname

**(b)** `setPhyMode()` is a direct `wifi_set_phy_mode` call (`ESP8266WiFiGeneric.cpp:364-366`); whether the SDK persists it is **unverified** (nothing in the core does). `setOutputPower(dBm)` converts to quarter-dB steps and clamps to 0 to 82, that is 0 to 20.5 dBm (`:380-392`). `hostname()` accepts up to 32 characters, the NONOS SDK limit, but the core checks the name against RFC 952 (at most 24 characters from `A-Z a-z 0-9 -`) and returns false for anything else while still applying it (`cores/esp8266/LwipIntf.cpp:145-176`). Set it before `begin()` so the first DHCP request carries it; set later, the core renews the DHCP lease to push the new name (`:178-193`). The stock firmware registers an mDNS name (strings `.local`, hostname of the form `ESP-xxxxxx` seen on the router) **(r)**; the ESP8266 firmware sets the hostname before `begin()` and reuses it for ArduinoOTA **(p)**; the ESP32 project sets it before `mode()` with the comment "before mode() so DHCP sees it" **(p)**.

### `WiFiMulti`

**(b)** `ESP8266WiFiMulti::run(connectTimeoutMs)` blocks for up to the timeout per attempt (`ESP8266WiFiMulti.h:69`). It is a convenience for a list of known networks, not a provisioning mechanism; it still needs every SSID compiled in or loaded from a file. It also calls `WiFi.disconnect()` before every scan (`ESP8266WiFiMulti.cpp:233`), and see the next paragraph for what that does.

### `WiFi.disconnect()` erases credentials by default

**(b)** `disconnect(bool wifioff = false, bool eraseCredentials = true)` (`ESP8266WiFiSTA.h:52-53`) blanks the SSID and password in the station config before disconnecting (`ESP8266WiFiSTA.cpp:360-390`). With `persistent(true)` that write goes to flash and destroys the saved credentials a stored-credentials fallback depends on; with `persistent(false)` it clears the current config only. To drop a connection and keep the credentials, call `WiFi.disconnect(false, false)`.

### Services that need the network: start them on the first connection, not in `setup()`

**(p)** A third ESP8266 field project, a mains-powered sensor logger on a D1 Mini with compiled-in credentials, waited up to 30 s in `setup()` for the connection and then ran `if (WiFi.status() != WL_CONNECTED) return;` at the top of its SNTP and ArduinoOTA setup functions. When the access point was not up within those 30 s (a power cut the router recovers from more slowly than the ESP8266 does), the SDK's reconnect policy joined the network later, the web server answered, and everything else stayed off until someone power-cycled the board: no OTA, no mDNS name, and every record stamped with epoch 0.

**(i)** The connection attempt in `setup()` is not the only moment the network can arrive. Anything that needs it belongs behind a "first time online" check in `loop()`, as the reference implementation below does for ArduinoOTA. **(b)** `configTime()` only stores the servers and calls `sntp_init()` (`cores/esp8266/time.cpp:232-241`), with no check that the station is connected; whether lwIP's SNTP then recovers by itself when the network arrives later was **not tested** for this note, so the safe form is the same first-connection check.

**(f)** The fix, a once-a-second check in `loop()` that starts SNTP, ArduinoOTA and mDNS on the first `WL_CONNECTED`, was deployed to that device. It has not yet been exercised by a boot without the network.

## The three firmwares, side by side

| Option | ESP8266 firmware (p) | Stock SmallTV Ultra V9.0.50 (r) | OpenGeekMagic (p) | ESP32 project (p) |
|---|---|---|---|---|
| Core | ESP8266 core 3.1.2, SDK 2.2.x `190703` | Arduino ESP8266 core, SDK string `compiled @ Jul 3 2019` (the same `190703` SDK) | Arduino core, unpinned | arduino-esp32 3.x |
| Credentials | compiled in from a gitignored header | captive portal, saved by the SDK (`/wifi.json`, `/wifisave`, soft-AP strings) | compiled in as `String` globals in `config.h` | portal, saved in Preferences |
| `persistent` | false | unverified | default (core-dependent) | false |
| Mode | `WIFI_STA` | STA, soft-AP `SmallTV-Ultra` for setup (string) | `AP_STA` from boot, AP always on | STA, `AP_STA` while the portal is open |
| Hostname | before `begin()`, shared with OTA | mDNS present | `ota_hostname` default `12345678` | before `mode()` |
| Reconnect | SDK auto-reconnect on, restart after 10 min offline | `no %s found, reconnect after 1s` (scan-then-connect loop) | unverified | SDK off, own timer in `loop()` |
| Sleep | SDK default (modem sleep) | unverified | SDK default | `setSleep(false)` |
| Static IP | no | optional (`check your static ip!`) | no | no |
| Provisioning fallback | **none** (at the time of the incident; a three-stage chain since) | portal at the SDK's default soft-AP address | none in practice: `setup()` blocks in `while (WiFi.status() != WL_CONNECTED)` before its DNS and web servers start (`OpenGeekMagic.ino:63-67`, `:89`, `:115`), so with an unreachable SSID the AP is up but serves nothing | portal with captive DNS and a temporary AP MAC |
| Firmware update | ArduinoOTA with password | HTTP form `POST /update`, field `firmware`, `.bin` or `.bin.gz` | ArduinoOTA, default password `12345678` | OTA |
| Time | SNTP `pool.ntp.org`, `time.nist.gov` | `ntp.aliyun.com` | NTP via UDP | SNTP |

Two things stand out. The stock firmware, which has to survive in customers' hands with no serial port, has every recovery feature: a portal, a scan-before-connect loop, a static-IP escape hatch and a web updater that accepts gzip. OpenGeekMagic ships with the weakest choices: credentials in source, a default OTA password that is also the OTA hostname, a soft-AP address that collides with the usual LAN gateway, and an access point that is always on but serves nothing until the station has connected, so it has the same strand failure as the field incident.

## Field note: the first flash that stranded a device (f)

The device ran the stock firmware and was reachable on the LAN. The ESP8266 firmware's demo build was uploaded through the stock web updater (`POST /update`, field `firmware`), which answered "Update Success! Rebooting...". The device then never reappeared: no ARP entry, no DHCP registration on the router (the stock hostname was still the only one the router knew), no mDNS, no answer to an ArduinoOTA invitation on UDP 8266, and the stock web port was closed, so the new sketch was running. The compiled SSID was not among the networks visible from a laptop on the same LAN. The sketch had exactly one connection path, `WiFi.begin(WIFI_SSID, WIFI_PASS)`, and its only other behaviour was a restart every 10 minutes. With no USB-to-serial on the board, the remaining recovery path is the serial pads with GPIO0 held low at power-up.

What would have prevented it, in order of cost:

1. **Check the SSID is visible before the first flash.** On macOS, `system_profiler SPAirPortDataType` lists nearby networks with band and security; on Linux, `nmcli dev wifi`. Confirm 2.4 GHz and WPA2 while you are there.
2. **Fall back to the stored credentials**, if the SDK sectors hold any: read with `wifi_station_get_config_default()` *before* the first `begin(ssid, pass)` (a bare `begin()` after it just retries the compiled SSID, see above), at zero flash cost. On this hardware they held nothing (see above), so this step only pays off once the sketch has saved a network itself.
3. **Open a recovery access point with a password-protected web updater** after the fallbacks fail, which is what the stock firmware does. On the ESP8266 this is `ESP8266WebServer` plus `ESP8266HTTPUpdateServer`: measured on the reference sketch below, about 22 KB of flash and 0.5 KB of static RAM, plus heap while a client is connected.

## Reference implementation: three-stage connect with a recovery updater

The sketch below compiles for `board = esp12e` on `espressif8266@4.2.1` (core 3.1.2) with `-Wall -Wextra` and no warnings. It has **not** been run on hardware; the stored-credentials stage and the soft-AP behaviour while the station retries are unverified (see the notes). Credentials live in a gitignored `secrets.h` with `WIFI_SSID`, `WIFI_PASS` and `OTA_PASS` as string macros; `OTA_PASS` is also the recovery AP's WPA2 passphrase and the web updater's password, so it must be 8 to 63 characters and not a default.

```cpp
// ESP8266 Arduino core 3.1.2. Station connect with a three-stage fallback and a
// recovery access point, so a wrong compiled SSID can never strand the device.
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ESP8266HTTPUpdateServer.h>
#include <ArduinoOTA.h>
extern "C" {
#include <user_interface.h>                  // wifi_station_get_config_default()
}
#include "secrets.h"                         // gitignored: WIFI_SSID, WIFI_PASS, OTA_PASS

static const char* HOSTNAME      = "my-device";          // <= 24 chars from A-Z a-z 0-9 '-' (RFC 952, what the core checks)
static const char* RECOVERY_SSID = "my-device-recovery";
static const uint32_t STAGE_MS   = 60000;                // per stage before falling back
static const uint32_t RETRY_MS   = 120000;               // station retry interval while in recovery
static const uint32_t RESTART_MS = 600000;               // offline this long after having been online: restart

// softAP() silently refuses a passphrase outside 8..63 characters: no recovery AP at all.
static_assert(sizeof(OTA_PASS) - 1 >= 8 && sizeof(OTA_PASS) - 1 <= 63, "OTA_PASS: 8 to 63 characters");

enum Stage : uint8_t { STAGE_COMPILED, STAGE_STORED, STAGE_RECOVERY };
static Stage stage = STAGE_COMPILED;
static uint32_t stageStartMs = 0, retryMs = 0, offlineSinceMs = 0;
static bool everOnline = false, otaStarted = false;
static char storedSsid[33], storedPass[65];              // SDK fields are 32/64 bytes, not NUL-terminated when full
static bool haveStored = false;

static ESP8266WebServer server(80);
static ESP8266HTTPUpdateServer updater;

static void copyField(const uint8_t* in, size_t n, char* out) {
    size_t len = 0;
    while (len < n && in[len]) len++;
    memcpy(out, in, len);
    out[len] = 0;
}

static void startStage(Stage s) {
    stage = s;
    stageStartMs = millis();
    switch (s) {
        case STAGE_COMPILED:
            WiFi.begin(WIFI_SSID, WIFI_PASS);            // does not wait for the connection
            break;
        case STAGE_STORED:
            WiFi.begin(storedSsid, storedPass);          // the copy taken in setup(), before stage 1 replaced the SDK's current config
            break;
        case STAGE_RECOVERY:
            WiFi.setAutoReconnect(false);                // a station that keeps scanning pulls the AP off channel
            WiFi.mode(WIFI_AP_STA);
            if (!WiFi.softAP(RECOVERY_SSID, OTA_PASS)) Serial.println("softAP failed");
            WiFi.begin(WIFI_SSID, WIFI_PASS);            // one attempt; retried from loop() only while the AP is idle
            retryMs = millis();
            break;
    }
    Serial.printf("WiFi stage %u\n", (unsigned)s);
}

static void leaveRecovery() {                            // the compiled network came back: plain station again
    WiFi.softAPdisconnect(true);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    stage = STAGE_COMPILED;
}

void setup() {
    Serial.begin(115200);
    WiFi.persistent(false);                 // never rewrite the SDK's flash config from this sketch
    WiFi.mode(WIFI_STA);
    // Read the saved credentials BEFORE the first begin(ssid, pass): even with persistent(false)
    // that call replaces the SDK's *current* config, and a bare begin() only reconnects with it.
    station_config saved;
    if (wifi_station_get_config_default(&saved)) {
        copyField(saved.ssid, sizeof(saved.ssid), storedSsid);
        copyField(saved.password, sizeof(saved.password), storedPass);
        haveStored = storedSsid[0] != 0;
    }
    WiFi.hostname(HOSTNAME);                // before begin(), so the first DHCP request carries it
    WiFi.setSleepMode(WIFI_NONE_SLEEP);     // mains powered: no modem sleep, no DTIM latency
    WiFi.setAutoReconnect(true);            // the SDK re-associates; the stages cover everything else
    // The updater is up from the first second, on the LAN and later on the recovery AP. It must
    // have a password: without one, anyone who can reach port 80 can replace the firmware.
    updater.setup(&server, "/update", "admin", OTA_PASS);
    server.begin();
    ArduinoOTA.setHostname(HOSTNAME);
    ArduinoOTA.setPassword(OTA_PASS);
    startStage(STAGE_COMPILED);
}

void loop() {
    const bool online = WiFi.status() == WL_CONNECTED;
    if (online) {
        if (!otaStarted) { ArduinoOTA.begin(); otaStarted = true; }
        ArduinoOTA.handle();
        stageStartMs = millis();            // a live link resets the fallback clock
        offlineSinceMs = 0;
        everOnline = true;
        if (stage == STAGE_RECOVERY) leaveRecovery();
    } else if (everOnline) {
        // Was online and lost the network: the configuration is fine, so no fallback and no open
        // access point after every router reboot. Restart after a while; the next boot gets a fresh chain.
        if (offlineSinceMs == 0) offlineSinceMs = millis() | 1;
        if (millis() - offlineSinceMs >= RESTART_MS) ESP.restart();
    } else if (stage == STAGE_RECOVERY) {
        if (WiFi.softAPgetStationNum() == 0 && millis() - retryMs >= RETRY_MS) {
            retryMs = millis();
            WiFi.begin(WIFI_SSID, WIFI_PASS);
        }
    } else if (millis() - stageStartMs >= STAGE_MS) {
        startStage(stage == STAGE_COMPILED && !haveStored ? STAGE_RECOVERY : (Stage)(stage + 1));
    }
    server.handleClient();
    delay(10);
}
```

Notes on the choices:

- `millis() - stageStartMs >= STAGE_MS` is wrap-safe. The signed form `(int32_t)(millis() - deadline) >= 0` with a deadline that only moves on failure goes false after 24.8 days; the [changelog](../../CHANGELOG.md) entry of 2026-10-15 records the same correction for the ESP32 guide.
- The chain only advances on a unit that has never been online since boot. A unit that was online and lost its network has a working configuration; stepping it into recovery would open an access point after every router reboot or power cut (routers often take longer than two minutes to come back), and nothing would ever close it. It restarts after `RESTART_MS` instead.
- In recovery the station is not left to the SDK's reconnect policy. **(h, unverified here)** The ESP8266 has one radio: a station that keeps scanning for an absent SSID takes the soft-AP off its channel, clients drop, and a firmware upload of a few hundred KB fails. So the station makes one attempt per `RETRY_MS`, and only while `softAPgetStationNum()` is 0. This is widely reported behaviour (it is why captive-portal libraries pause scanning while a client is connected) but has not been measured on this board.
- The access point closes as soon as the station is online (`leaveRecovery()`), so the recovery network is not a permanent second way in.
- Not in the sketch, but worth the ~1 KB: a `GET /wifi` form and a `POST /wifi` handler behind the same password that validates the fields (SSID 1 to 32 bytes; password empty, 8 to 63 characters, or 64 hex digits) and saves them with `WiFi.persistent(true); WiFi.begin(ssid, pass); WiFi.persistent(false);`. The ESP8266 firmware does this; saving over the LAN and rebooting showed the SDK handing the network back at boot.
- `ESP8266HTTPUpdateServer` accepts the same `multipart/form-data` upload as the vendor's page, and its `setup()` without a user and password skips authentication entirely (`ESP8266HTTPUpdateServer-impl.h:57-68`); always pass both. It also accepts a `filesystem` field that overwrites the whole filesystem region, another reason for the password. From a laptop joined to the recovery network: `curl -u admin:<OTA_PASS> -F "firmware=@firmware.bin" http://192.168.4.1/update` (the SDK's default soft-AP address). HTTP Basic sends the password in clear text; ArduinoOTA uses an MD5 challenge instead, so prefer it on the LAN and keep the web updater for recovery.
- Leave `persistent(false)`: the recovery stage must not overwrite the stored credentials that stage 2 reads.
- Status is polled with `WiFi.status()`; the event handlers described above are not needed for this, and polling avoids the handle-lifetime trap.

## Pre-flight checklist for an ESP8266 without USB

- The SSID is in range, 2.4 GHz, WPA2-Personal or open; the passphrase is at most 64 characters. **(b, h)**
- `WiFi.persistent(false)` before the first `mode()` or `begin()`, unless the sketch deliberately wants the SDK to store what it sets. **(b)**
- `WiFi.hostname()` before `begin()`, 24 characters or fewer from `A-Z a-z 0-9 -`. **(b)**
- `WiFi.setSleepMode(WIFI_NONE_SLEEP)` on mains power, or accept DTIM latency. **(h)**
- Event handles stored in globals, handlers that only set flags. **(b)**
- A fallback that needs no serial port: the SDK's stored credentials, read before the first `begin(ssid, pass)`, then a password-protected recovery AP with a web updater, and only for a unit that has not been online since boot. **(b, f)**
- No `WiFi.disconnect()` without `(false, false)` anywhere a stored-credentials fallback matters. **(b)**
- A stock firmware image kept locally with its published checksum, so the device can be returned to the vendor's firmware through the same updater if the sketch misbehaves. **(f)**
- A first flash done with a build whose only job is to join WiFi and serve OTA; application code starts after a delay, so a crashing app never blocks the updater. **(p)**
- Every network-dependent service (SNTP, ArduinoOTA, mDNS) started from `loop()` on the first connection, not from `setup()` behind a one-time status check. **(p)** A client that holds a connection, such as MQTT, needs the same start and its own reconnect after later drops. **(i)**

## Common mistakes to avoid

- Compiling credentials without checking the network exists, on a board with no serial port. **(f)**
- Treating `WiFi.begin()`'s return value as a result; it is the status at the instant of return, almost always `WL_DISCONNECTED`. **(b)**
- Keeping a `WiFiEventHandler` in a local variable. **(b)**
- Calling a bare `WiFi.begin()` after `begin(ssid, pass)` and expecting the credentials saved in flash; it reconnects with the current config, which is now the compiled SSID. **(b)**
- `WiFi.disconnect()` with the default arguments on a sketch with `persistent(true)`: it erases the saved credentials. `WiFiMulti` does this before every scan. **(b)**
- Expecting `conf.channel` or an all-channel scan from the `channel` argument on the default SDK 2.2.x build; only the radio-channel switch is compiled in. **(b)**
- A soft-AP address equal to the usual LAN gateway (OpenGeekMagic's choice). **(p)**
- A recovery updater without a password, or one that stays open for good. **(b, p)**
- Stepping into a recovery access point whenever the network is lost, instead of only when it has never been joined since boot. **(p)**
- Default OTA passwords (`12345678`, the example value), and an OTA hostname equal to the password. **(p)**
- Calling `WiFi.mode()` from an event callback and assuming the mode has changed when it returns. **(b)**
- `if (WiFi.status() != WL_CONNECTED) return;` at the top of a service's setup function called once from `setup()`: a slow router leaves the service off until the next power cycle. **(p)**

## Sources

- ESP8266 Arduino core 3.1.2 source, as installed by PlatformIO (`framework-arduinoespressif8266 3.30102.0`): `cores/esp8266/time.cpp` (`configTime()`), `libraries/ESP8266WiFi/src/ESP8266WiFiGeneric.cpp`, `ESP8266WiFiSTA.cpp`, `ESP8266WiFiGeneric.h`, `ESP8266WiFiMulti.h`, `enable_wifi_at_boot_time.cpp`; `cores/esp8266/core_version.h`; `platform.txt`. Upstream: https://github.com/esp8266/Arduino/tree/3.1.2
- GeekMagic SmallTV Ultra stock firmware V9.0.50: https://github.com/GeekMagicClock/smalltv-ultra (strings and disassembly of `FW-Smalltv-Ultra-V9.0.50.bin`; disassembled with `xtensa-lx106-elf-objdump` after wrapping each image segment in an ELF with `objcopy`, because binutils 2.32's raw-binary mode crashes on Xtensa).
- OpenGeekMagic: https://github.com/Cancro29/OpenGeekMagic (`config.h`, `OpenGeekMagic.ino`).
- Espressif, ESP8266 Non-OS SDK API Reference (sleep types, `wifi_station_set_reconnect_policy`, `wifi_station_set_auto_connect`), and the ESP8266EX datasheet (2.4 GHz 802.11 b/g/n, WPA/WPA2).
- Companion guide: [ESP32 WiFi best practices](ESP32%20WiFi%20best%20practices.md), Practices 4 and 5 and the changelog entry on the signed-timestamp comparison.
