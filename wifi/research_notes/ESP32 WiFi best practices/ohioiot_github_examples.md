# OhioIoT ESP32 WiFi Examples (GitHub org `OhioIoT-ESP32-WiFi-Examples`) — implementation patterns

Scope: every repository in https://github.com/OhioIoT-ESP32-WiFi-Examples (5 public repos, no archived/forked repos; org created 2024-12-20; author of all commits: Larry (@ohioiot)). All repos were cloned with full history on 2026-09-19 and every non-binary file was read (`.ino`, `.cpp`, `.h`, `platformio.ini`, `README.md`, `reference/*.txt`, `.gitignore`, `.vscode/extensions.json`, `LICENSE`). Every README was copied to `research_notes/ESP32 WiFi best practices/repo_readmes/<repo>_README.md`. Local clones: a local clone (not published).

Related orgs checked: `OhioIoT-Examples` (the original org name seen in merge-commit messages and old README clone URLs) now contains only a `.github` repo; user `OhioIoT` has one unrelated repo (`Tunnel`). So the five repos below are the complete corpus.

| Repo | Video | Repo created / last code change | Purpose (from GitHub description) |
|---|---|---|---|
| Intro-To-Events | "ESP32 WiFi: Intro To Events" https://www.youtube.com/watch?v=AT4uNl0lJK8 | 2025-08-25 / code 2025-09-16 | "engaging with the events provided by WiFi.h and logging them" |
| Clock-Your-Connectivity-Check | "Clock Your Connectivity Check" https://youtu.be/ByqUEEmW6Do | 2025-08-25 / code 2025-09-04 | "benchmarking the CPU cost of the various methods of detecting the WiFi connection state. The key takeaway is that WiFi events provide a much faster way to check for WiFi." |
| Reconnect-The-Right-Way | "Reconnect The Right Way" https://youtu.be/Ie_zWN5bujE | 2025-08-25 / code 2025-09-19 | "the existing reconnect logic already built into WiFi.h and how we can code to work with that context" |
| Dont-Upload-Your-Credentials | "Don't Upload Your Credentials" https://youtu.be/nk0qH0ebe_I | 2025-09-10 / code 2025-09-10 | "using headers files and #include statements to bring credentials into your source files without uploading them to the cloud" |
| Final-Checklist | "ESP32 WiFi: Your Next-Level Library" https://www.youtube.com/watch?v=He9YtNsHtYU | 2025-08-25 / code 2025-09-16 | final video; description text reused from Intro-To-Events |

Sources for the table: `gh repo list` / `gh api orgs/.../repos` output and `git log` in each clone; README Overview sections linked below.

---

## Sketch structure: how the code is organised and how state is shared between the WiFi event task and `loop()`

### Takeaway
Four of the five repos share one tiny library, `lib/wifi_tools/` (a `WiFi_Tools` class with a single global instance `wifi_tools`), that wraps `WiFi.onEvent` + `WiFi.begin`, exposes a plain `bool is_connected` written by the event callback and read by `loop()`, and keeps all logging in a separate `wifi_tools_debug.cpp`. The sketch itself is 10–15 lines: `wifi_tools.log_events(); wifi_tools.begin(ssid, pass);` in `setup()`, `if (wifi_tools.is_connected) {…}` plus `wifi_tools.log_status();` in `loop()`. No mutex, atomic, volatile, queue, semaphore or event group is used anywhere.

### Cited Findings
- Library layout (identical across Intro/Reconnect/Dont-Upload/Final): `lib/wifi_tools/wifi_tools.h`, `wifi_tools.cpp` (begin/event handler/reconnect), `wifi_tools_debug.cpp` (`log_status()` and `_log_event()`); PlatformIO sketch in `src/main.cpp`; an Arduino-IDE copy of the sketch in `wifi_lab/wifi_lab.ino` (Reconnect, Dont-Upload) or `checklist/checklist.ino` (Final). — [Intro-To-Events tree](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events), [Reconnect tree](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way), [Final-Checklist tree](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist)
- Class definition (Intro-To-Events) — [lib/wifi_tools/wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.h):
  ```cpp
  #define STATUS_LOG_INTERVAL 1000
  class WiFi_Tools {
      public:
          WiFi_Tools();
          void begin(const char *, const char *);
          void log_events();
          void log_status();
          bool is_connected = false;
      private:
          bool _event_logging_enabled = false;
          unsigned long _status_timer;
          static void _event_handler(WiFiEvent_t, WiFiEventInfo_t);
          void _log_event(WiFiEvent_t, WiFiEventInfo_t);
  };
  extern WiFi_Tools wifi_tools;
  ```
- Single global instance defined in the .cpp: `WiFi_Tools wifi_tools;` and the static event handler reaches the instance through that global (`wifi_tools.is_connected = …`). — [Intro-To-Events/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Sketch (Intro-To-Events) — [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/src/main.cpp):
  ```cpp
  #include "wifi_tools.h"
  const char * ssid = "[your SSID]";
  const char * pass = "[your WiFi password]";
  void setup() {
  	Serial.begin(115200);
  	Serial.println("\n\tawake...\n");
  	wifi_tools.log_events();
  	wifi_tools.begin(ssid, pass);
  }
  void loop() {
  	if (wifi_tools.is_connected) {
  		// run the code that depends on the network
  	}
  	wifi_tools.log_status();
  }
  ```
- State sharing: the only shared state is `bool is_connected` (public, non-volatile, non-atomic), set in `_event_handler` on `ARDUINO_EVENT_WIFI_STA_GOT_IP` / `ARDUINO_EVENT_WIFI_STA_DISCONNECTED` and polled from `loop()`. In Reconnect/Final a second private flag `_should_reconnect` is also written by the handler and read by the loop-side `reconnect()`; `_first_disconnect`/`_is_first_disconnect` is written only by the handler. — [Final-Checklist/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.cpp), [wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.h)
- Logging is opt-in via a flag rather than compile-time: `void WiFi_Tools::log_events() { _event_logging_enabled = true; }`, and the handler begins with `if (wifi_tools._event_logging_enabled) wifi_tools._log_event(event, info);`. README: "To turn off logging, delete/uncomment the `wifi_tools.log_events()` and `wifi_tools.log_status()` function calls." — [Intro-To-Events/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/README.md), [wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp)
- `log_status()` is a `millis()`-throttled poll of `WiFi.status()` and `WiFi.RSSI()` every `STATUS_LOG_INTERVAL` (1000 ms), printing the numeric status and a name from a `switch` over `WL_NO_SHIELD`(255), `WL_IDLE_STATUS`(0), `WL_NO_SSID_AVAIL`(1), `WL_SCAN_COMPLETED`(2), `WL_CONNECTED`(3), `WL_CONNECT_FAILED`(4), `WL_CONNECTION_LOST`(5), `WL_DISCONNECTED`(6). — [Intro-To-Events/lib/wifi_tools/wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools_debug.cpp) (this file is byte-identical in Reconnect, Dont-Upload and Final; verified with `diff`)
- Arduino IDE compatibility is a stated design goal: "The library *wifi_tools*, found in the *lib/* folder, is compatible with ESP32 in Arduino IDE." with a folder diagram telling users to copy `lib/wifi_tools` to `arduino/libraries/` and paste `src/main.cpp` into a sketch. — [Intro-To-Events/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/README.md)
- Reconnect repo's Arduino sketch includes the library sources by relative path for development, then switches to a library include: `// #include "wifi_tools.h" // use this when wifi_tools is in libraries/` / `#include "../lib/wifi_tools/wifi_tools.h" // delete when wifi_tools is in libraries/` / `#include "../lib/wifi_tools/wifi_tools.cpp" // delete when …` / `#include "../lib/wifi_tools/wifi_tools_debug.cpp" // delete when …`. README: "That sketch directly links all three files in the ***lib/wifi_tools*** directory… When you are satisfied that it works: copy the ***wifi_tools*** folder to your Arduino shared ***libraries/*** folder; change your include in ***wifi_lab.ino*** to be `#include "wifi_tools.h"`". — [Reconnect-The-Right-Way/wifi_lab/wifi_lab.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/wifi_lab/wifi_lab.ino), [README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md)
- Three `reference/*.txt` files (identical in Intro, Reconnect, Dont-Upload) are copied lookup tables, not code: `events.txt` ("source: https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html#events-example", numbering `ARDUINO_EVENT_WIFI_READY`=0 … `ARDUINO_EVENT_WIFI_STA_DISCONNECTED`=5, `…GOT_IP`=7, `…LOST_IP`=8 … `ARDUINO_EVENT_MAX`=25), `statuses.txt` ("source: …/libraries/WiFi/src/WiFiType.h", the `wl_status_t` enum incl. `WL_STOPPED = 254, // obsolete`), `reasons.txt` ("source: …/libraries/WiFi/src/STA.cpp", the `WIFI_REASON_*` → string table). — [Intro-To-Events/reference/events.txt](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/reference/events.txt), [statuses.txt](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/reference/statuses.txt), [reasons.txt](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/reference/reasons.txt)
- The fifth repo (Clock-Your-Connectivity-Check) does not use `wifi_tools` at all; it is a stand-alone cycle-count benchmark harness (see FreeRTOS/benchmark section). — [Clock-Your-Connectivity-Check/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp)

### Inferences
- (Inference) Because `_event_handler` is `static` (required for a plain-function `WiFi.onEvent` callback) and reaches instance state through the global `wifi_tools`, the library is implicitly a singleton; the `extern WiFi_Tools wifi_tools;` in the header is the documented access path.
- (Inference) The author relies on a single-word `bool` write/read being effectively atomic on ESP32 and never discusses cross-task synchronisation; nothing in the code or READMEs mentions that the callback runs on a different FreeRTOS task than `loop()`.

### Gaps
- No repo contains commentary on thread-safety, `volatile`, or the task context of the event callback.

---

## Which WiFi events are handled, how handlers are registered, and whether the handler is kept short

### Takeaway
Handlers are registered once with the catch-all `WiFi.onEvent(_event_handler)` (signature `void(WiFiEvent_t, WiFiEventInfo_t)`), never with per-event filters. Only two events drive state — `ARDUINO_EVENT_WIFI_STA_GOT_IP` (→ `is_connected = true`) and `ARDUINO_EVENT_WIFI_STA_DISCONNECTED` (→ `is_connected = false`, evaluate reason, arm reconnect flag) — while the optional logger prints names for 9 STA events and ~56 disconnect reason codes. The handler body is short (flag assignments + optional `Serial` logging), but the repos never state "keep the handler short" as a rule; Serial printing inside the handler is done deliberately for teaching.

### Cited Findings
- Registration order in every `begin()`: `WiFi.onEvent(_event_handler);` is called before `WiFi.begin(ssid, pass);` (Intro) — [Intro-To-Events/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp):
  ```cpp
  void WiFi_Tools::begin(const char * ssid, const char * pass) {
  	WiFi.onEvent(_event_handler);	
  	WiFi.begin(ssid, pass);
  }
  ```
- Intro handler (uses `switch`; the reconnect spot is left as a TODO comment) — same file:
  ```cpp
  void WiFi_Tools::_event_handler(WiFiEvent_t event, WiFiEventInfo_t info) {
  	if (wifi_tools._event_logging_enabled) wifi_tools._log_event(event, info);
  	switch (event) {
  		case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
  			if (wifi_tools.is_connected) Serial.println("\n\tdisconnected...\n");
  			wifi_tools.is_connected = false;
  			// run your WiFi.reconnect() function
  			break;
  		case ARDUINO_EVENT_WIFI_STA_GOT_IP:
  			if (!wifi_tools.is_connected) Serial.println("\n\tconnected...\n");
  			wifi_tools.is_connected = true;
  			break;
  	}
  }
  ```
- Connected-ness is keyed on GOT_IP, not on `ARDUINO_EVENT_WIFI_STA_CONNECTED`; `STA_CONNECTED` and `STA_LOST_IP` are only logged, never acted on. — [Intro-To-Events/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp), [wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools_debug.cpp)
- The "edge" guards `if (wifi_tools.is_connected) Serial.println("disconnected")` / `if (!wifi_tools.is_connected) Serial.println("connected")` print the transition only once even though DISCONNECTED events repeat on every failed retry. — same files
- Later repos (Reconnect, Dont-Upload, Final) replace the `switch` with two `if (event == …)` blocks; the set of acted-on events is unchanged. — [Final-Checklist/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Events the logger names (with the numeric value comments from the source): `ARDUINO_EVENT_WIFI_READY // 0`, `WIFI_SCAN_DONE // 1`, `WIFI_STA_START // 2`, `WIFI_STA_STOP // 3`, `WIFI_STA_CONNECTED // 4`, `WIFI_STA_DISCONNECTED // 5`, `WIFI_STA_AUTHMODE_CHANGE // 6`, `WIFI_STA_GOT_IP // 7`, `WIFI_STA_LOST_IP // 8`. AP, WPS, ETH and IPv6 events are not logged. — [Intro-To-Events/lib/wifi_tools/wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools_debug.cpp)
- Disconnect reason is read from the event payload as `int reason = info.wifi_sta_disconnected.reason;` and printed with a `switch` covering `WIFI_REASON_UNSPECIFIED` … `WIFI_REASON_ASSOC_COMEBACK_TIME_TOO_LONG` (the full list mirrors `reference/reasons.txt`; notable entries: `BEACON_TIMEOUT`, `NO_AP_FOUND`, `AUTH_FAIL`, `ASSOC_FAIL`, `HANDSHAKE_TIMEOUT`, `CONNECTION_FAIL`, `ROAMING`, `ASSOC_LEAVE`). — same file
- The GitHub description of Clock-Your-Connectivity-Check states the motivation for events over polling: "The key takeaway is that WiFi events provide a much faster way to check for WiFi." — [org repo list](https://github.com/OhioIoT-ESP32-WiFi-Examples)
- Old Reconnect README title (2025-09-12, later replaced) called the reconnect video "ESP32 WiFi - Fastest WiFi Check Using Events". — git history `93dcba0` of [Reconnect-The-Right-Way/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md)

### Inferences
- (Inference) The library deliberately keeps state-changing logic to two events and pushes all diagnostics behind a runtime flag so the same handler can serve as both a teaching logger and a production-ish minimal handler.
- (Inference) No `WiFi.onEvent(cb, ARDUINO_EVENT_…)` filtered registration or `WiFi.removeEvent` appears anywhere; all filtering is done inside the single callback.

### Gaps
- The repos never explain (in code or README) why GOT_IP rather than STA_CONNECTED is the "connected" criterion; any explanation would be in the videos, which were not reviewed.
- No statement in the repos about handler-length limits or which task the callback runs on.

---

## How reconnection is implemented and which disconnect reason codes are treated specially

### Takeaway
The pattern is: disable the core's auto-reconnect (`WiFi.setAutoReconnect(false)`), have the DISCONNECTED handler merely *arm* a `_should_reconnect` flag (suppressed when the reason is `WIFI_REASON_ASSOC_LEAVE`, i.e. a user-initiated `WiFi.disconnect()`, or when it is the very first disconnect event after boot), and have `loop()` call `wifi_tools.reconnect()` whenever `!is_connected`, which fires `WiFi.reconnect()` at most once per `RECONNECT_INTERVAL` (10 s). There is no retry limit and no backoff. The move of the actual `WiFi.reconnect()` call out of the event handler and into `loop()` happened *after* the video was published and is documented with dated README notes explaining why.

### Cited Findings
- Final recommended code — [Final-Checklist/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.cpp) (verbatim, entire file minus `log_events`):
  ```cpp
  void WiFi_Tools::begin(const char * ssid, const char * pass) {
  	WiFi.setAutoReconnect(false);
  	WiFi.persistent(false);
  	WiFi.onEvent(_event_handler);
  	WiFi.begin(ssid, pass);
  }

  void WiFi_Tools::reconnect() {
  	if ((millis() - _reconnect_timer > RECONNECT_INTERVAL) && _should_reconnect) {
  		Serial.println("\n\treconnecting...\n");
  		WiFi.reconnect();
  		_reconnect_timer = millis();
  	}
  }

  void WiFi_Tools::_event_handler(WiFiEvent_t event, WiFiEventInfo_t info) {
  	if (wifi_tools._event_logging_enabled) wifi_tools._log_event(event, info);
  	if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
  		if (wifi_tools.is_connected) Serial.println("\n\tdisconnected...\n");
  		wifi_tools.is_connected = false;
  		bool user_disconnected = info.wifi_sta_disconnected.reason == WIFI_REASON_ASSOC_LEAVE;
  		wifi_tools._should_reconnect = !(user_disconnected || wifi_tools._first_disconnect);
  		wifi_tools._first_disconnect = false;
  	}
  	if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
  		if (!wifi_tools.is_connected) Serial.println("\n\tconnected...\n");
  		wifi_tools.is_connected = true;
  	}
  }
  ```
  with `#define RECONNECT_INTERVAL 10000` and `#define STATUS_LOG_INTERVAL 1000` in [wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.h).
- Final sketch loop: `if (!wifi_tools.is_connected) wifi_tools.reconnect();` then `wifi_tools.log_status();` — [Final-Checklist/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/src/main.cpp)
- Only one reason code is special-cased: `WIFI_REASON_ASSOC_LEAVE` (named `_manually_disconnected` in Reconnect/Dont-Upload, `user_disconnected` in Final) suppresses reconnection. All other reasons are treated alike. — [Reconnect-The-Right-Way/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.cpp), [Final-Checklist/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.cpp)
- First-disconnect suppression: `_is_first_disconnect = true` / `_first_disconnect = true` initial value; the first DISCONNECTED event after boot never arms a reconnect. — same files. (No code comment explains this; see Inferences.)
- Version shown in the video (first commit `18e8e91`, 2025-09-05) called the timer-gated reconnect directly from inside the handler: `if (!_manually_disconnected && !wifi_tools._is_first_disconnect) { wifi_tools._reconnect(); }` with `_reconnect()` = `if (millis() - _reconnect_timer > RECONNECT_INTERVAL) { Serial.println("\tcalling for reconnection..."); WiFi.reconnect(); _reconnect_timer = millis(); }`. — git history of [Reconnect-The-Right-Way/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.cpp) (commit 18e8e91). The Dont-Upload repo still ships exactly this in-handler version. — [Dont-Upload-Your-Credentials/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Post-video fix #1 (commit `90d906c`, 2025-09-15): replaced `wifi_tools._reconnect();` in the handler with `WiFi.reconnect();  // CHANGED AFTER VIDEO PUBLICATION.  SEE THE README.md`. README rationale (verbatim): "09-15-2025: Re-inserted `WiFi.reconnect()` as the reconnect function in the event handler.  `wifi_tools.reconnect()` is only calling `WiFi.reconnect()` after the timer exceeds he threshold.  This works if we are constantly polling this function in the loop whenever `!wifi_tools.is_connected`. Events happen when they happen.  If your disconnected event happens before the timer is exceeded - no reconnect." — [Reconnect-The-Right-Way/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md)
- Post-video fix #2 (commit `c4e3ec5`, 2025-09-19, "moved reconnect to loop"): handler now sets `wifi_tools._should_reconnect = true;	// CHANGED AFTER VIDEO PUBLICATION.  SEE THE README.md` (both prior calls left commented out: `// wifi_tools._reconnect();` `// WiFi.reconnect();`), `_reconnect()` gained `&& _should_reconnect`, and `src/main.cpp` gained `} else { wifi_tools.reconnect();	// CHANGED AFTER VIDEO PUBLICATION.  SEE THE README.md }`. README rationale (verbatim): "09-19-2025: My observation thus far was that a disconnect event is called every time you call WiFi.begin() and fail to connect.  That doesn't mean it's always the case.  Until it is confirmed, we need to keep checking the reconnect() function in the loop whenever it is the case that we are not connected.  See more at the 13:38 mark of [ESP32 WiFi - Final Checklist](https://youtu.be/He9YtNsHtYU)." — [Reconnect-The-Right-Way/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md), [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/src/main.cpp), [wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.h)
- The repo description frames the approach as cooperating with core behaviour: "the existing reconnect logic already built into WiFi.h and how we can code to work with that context." — [org repo list](https://github.com/OhioIoT-ESP32-WiFi-Examples)
- `WiFi.reconnect()` is the only reconnect primitive used; `WiFi.begin()` is never re-called, `WiFi.disconnect()` is never called, and no retry counter, maximum attempts, exponential backoff, or `ESP.restart()` fallback exists in any repo. — all `wifi_tools.cpp` files above
- Defect in the shipped Reconnect repo (verified by reading HEAD): `src/main.cpp` calls the public `wifi_tools.reconnect()` but `wifi_tools.h` only declares `private: void _reconnect();` (no public `reconnect()`), and `_should_reconnect` is set `true` but never reset to `false`. As committed, the PlatformIO project in Reconnect-The-Right-Way should not compile; the corrected, compiling form is in Final-Checklist. — [Reconnect-The-Right-Way/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/src/main.cpp) vs [wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.h)

### Inferences
- (Inference) The first-disconnect suppression exists because, with `setAutoReconnect(false)`, the author observed a DISCONNECTED event delivered as part of the initial `WiFi.begin()` sequence (the 09-19 README note says "a disconnect event is called every time you call WiFi.begin() and fail to connect"); suppressing it avoids an immediate reconnect storm at boot. Not stated in code.
- (Inference) The `ASSOC_LEAVE` check is meant to detect the station itself leaving (i.e. after `WiFi.disconnect()`), so intentional disconnects are not undone by the auto-reconnect logic. Not stated in code beyond the variable names `_manually_disconnected` / `user_disconnected`.
- (Inference) The lesson the author drew, across the two post-video fixes, is: an event-driven reconnect that is *also* time-gated cannot live only in the handler, because the gate may reject the one event you get; poll the gated reconnect from `loop()` while disconnected and let the handler only set the flag.
- (Inference) Because `_should_reconnect` is never cleared in Final either, once armed it stays armed; `is_connected` (GOT_IP) is what stops `loop()` from calling `reconnect()`.

### Gaps
- The repos give no measurements of how long `WiFi.reconnect()` takes, no discussion of `WL_CONNECT_FAILED`/`NO_AP_FOUND`/`AUTH_FAIL` handling, and no "give up / restart" strategy.
- The "13:38 mark" explanation lives in the video, not the repo.

---

## What settings are applied before `WiFi.begin`

### Takeaway
The pre-`begin` configuration is minimal and grows by one call per step: Intro registers only the event handler; Reconnect and Dont-Upload add `WiFi.setAutoReconnect(false)`; Final-Checklist adds `WiFi.persistent(false)`. `WiFi.mode`, `WiFi.setSleep`, `setHostname`, `WiFi.config` (static IP), `setTxPower`, `setMinSecurity`, `setScanMethod`, `setSortMethod` are never called in any repo.

### Cited Findings
- Intro-To-Events: `WiFi.onEvent(_event_handler); WiFi.begin(ssid, pass);` only. — [Intro-To-Events/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Reconnect-The-Right-Way and Dont-Upload-Your-Credentials: `WiFi.setAutoReconnect(false); WiFi.onEvent(_event_handler); WiFi.begin(ssid, pass);`. — [Reconnect/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.cpp), [Dont-Upload/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Final-Checklist: `WiFi.setAutoReconnect(false); WiFi.persistent(false); WiFi.onEvent(_event_handler); WiFi.begin(ssid, pass);`. — [Final-Checklist/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools.cpp)
- Grep of all cloned sources for `WiFi.mode`, `setSleep`, `setHostname`, `WiFi.config`, `setTxPower`, `setMinSecurity`, `setScanMethod`, `setSortMethod`, `WiFi.disconnect`, `esp_wifi_` returns no matches. — local clones (verified 2026-09-19)
- Credentials handling (the Dont-Upload step): `lib/creds/creds.h` = `#pragma once` / `#define WIFI_SSID "[add your ssid]"` / `#define WIFI_PASS "[add your pass]"`; the library conditionally provides a zero-arg `begin()`: in the header `#if __has_include("creds.h") void begin(); #endif` and in the .cpp `#if __has_include("creds.h") #include "creds.h" #endif` … `void WiFi_Tools::begin() { WiFi.setAutoReconnect(false); WiFi.onEvent(_event_handler); WiFi.begin(WIFI_SSID, WIFI_PASS); }`; PlatformIO sketch calls `wifi_tools.begin();`, Arduino sketch `#include "creds.h"` then `wifi_tools.begin(WIFI_SSID, WIFI_PASS);`. — [Dont-Upload/lib/creds/creds.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/lib/creds/creds.h), [wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/lib/wifi_tools/wifi_tools.h), [wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/lib/wifi_tools/wifi_tools.cpp), [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/src/main.cpp), [wifi_lab/wifi_lab.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/wifi_lab/wifi_lab.ino)
- Final-Checklist drops the `__has_include` trick and instead ignores the header: `.gitignore` adds `src/credentials.h`; `src/main.cpp` does `#include "wifi_tools.h"` / `#include "credentials.h"` and `wifi_tools.begin(WIFI_SSID, WIFI_PASS);`. (The `src/credentials.h` file is therefore absent from the repo; the README's instruction to edit `lib/creds/creds.h` is stale.) — [Final-Checklist/.gitignore](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/.gitignore), [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/src/main.cpp), [README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/README.md)
- Contrary to the Dont-Upload lesson, `Final-Checklist/checklist/credentials.h` is committed with a real-looking SSID and password (neither reproduced here), and the same pair appeared in `Reconnect-The-Right-Way/wifi_lab/wifi_lab.ino` history before commit `92d453d` "replaced WiFi credentials with placeholders". — [Final-Checklist/checklist/credentials.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/checklist/credentials.h); Reconnect git history

### Inferences
- (Inference) `WiFi.persistent(false)` was added in the final step so the core does not write SSID/password to NVS on every `begin()`; no comment or README text gives this reason, so the motivation is unconfirmed.
- (Inference) `setAutoReconnect(false)` is set so the library's own timer-gated reconnect is the only reconnect path (avoids the core's immediate retry loop competing with it); the README's phrase "work with that context" is the closest stated rationale.

### Gaps
- No repo explains `persistent(false)`; no repo touches `WiFi.mode(WIFI_STA)` (the core default of STA is relied upon implicitly).

---

## How the examples progress from repo to repo, and the recommended final pattern

### Takeaway
The series ("Nail Down Your WiFi", later "a next-level WiFi library") progresses: (1) Intro-To-Events — register `onEvent`, log every event/reason/status, expose `is_connected`; (2) Clock-Your-Connectivity-Check — a cycle-count benchmark proving an event-set boolean is far cheaper to test than `WiFi.status()`; (3) Reconnect-The-Right-Way — `setAutoReconnect(false)`, reason-aware, timer-gated `WiFi.reconnect()`; (4) Dont-Upload-Your-Credentials — move SSID/password into an un-committed header via `__has_include`; (5) Final-Checklist — the consolidated library: `setAutoReconnect(false)`, `persistent(false)`, handler arms `_should_reconnect`, `loop()` polls `reconnect()` when not connected.

### Cited Findings
- Early README (Intro, commit `7e04fe8`, 2025-08-30): "This code serves as an interim stop (step 1 of 4) in a series of videos marching toward your next-level WiFi library… It is the first in this video series 'Nail Down Your WiFi'". — git history of [Intro-To-Events/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/README.md)
- Early Reconnect README (commit `68791ed`, 2025-09-02) listed the planned order: "ESP32 WiFi - Introduction To Events", "ESP32 WiFi - Clocking Your Functions", "ESP32 WiFi - Get Reconnected". — git history of [Reconnect-The-Right-Way/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md)
- Final-Checklist README: "the final video in a series on building a next-level WiFi library for ESP32 IoT developers." — [Final-Checklist/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/README.md)
- Chronology by first code commit: Intro 2025-08-29 → Clock 2025-09-01 → Reconnect 2025-09-05 → Dont-Upload 2025-09-10 → Final 2025-09-16 (Reconnect patched 09-15 and 09-19). — `git log` of each clone
- Diff of library between steps (verified with `diff`): Intro→Reconnect adds `RECONNECT_INTERVAL`, `_is_first_disconnect`, `_reconnect_timer`, `_reconnect()`, `setAutoReconnect(false)`, ASSOC_LEAVE check; Reconnect→Dont-Upload adds the `__has_include("creds.h")` overload (and reverts the post-video patches, since it was forked 09-10); Dont-Upload→Final renames `_reconnect`→public `reconnect`, `_is_first_disconnect`→`_first_disconnect`, adds `_should_reconnect`, `persistent(false)`, drops the creds overload, switches header guard to `#pragma once`. `wifi_tools_debug.cpp` is identical in all four. — files linked in previous sections
- Recommended final sketch (verbatim) — [Final-Checklist/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/src/main.cpp):
  ```cpp
  #include "wifi_tools.h"
  #include "credentials.h"
  void setup() {
      Serial.begin(115200);
      Serial.println("\n\tawake...\n");
      wifi_tools.log_events();
      wifi_tools.begin(WIFI_SSID, WIFI_PASS);
  }
  void loop() {
      if (!wifi_tools.is_connected) wifi_tools.reconnect(); 
      wifi_tools.log_status();
  }
  ```
- Note: the Final-Checklist sketch no longer contains the `if (wifi_tools.is_connected) { // run the code that depends on the network }` block that all earlier sketches carried. — same file vs [Intro-To-Events/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/src/main.cpp)

### Inferences
- (Inference) The GitHub description of Final-Checklist is a copy of Intro-To-Events' text (both say "focused on engaging with the events provided by WiFi.h and logging them"), so the description should not be read as describing the final content.
- (Inference) Dont-Upload-Your-Credentials was branched from the pre-fix Reconnect code, which is why it still calls `_reconnect()` inside the event handler — the author's later "reconnect belongs in loop()" conclusion did not get back-ported to it.

### Gaps
- The videos (not reviewed) presumably contain the numbers from the benchmark and the "final checklist" itself; the Final-Checklist repo contains no checklist document, only code.

---

## FreeRTOS usage, watchdog / brownout / power notes, and the connectivity-check benchmark

### Takeaway
No FreeRTOS API (no `xTaskCreate`, semaphores, queues, event groups), no watchdog, brownout, `delay()`, light-sleep or Tx-power handling appears in any repo. The only "performance" content is the Clock-Your-Connectivity-Check cycle-count harness, which explains in comments how to keep the compiler from optimising the tested expression away.

### Cited Findings
- Grep of all sources for `xTask`, `vTask`, `Semaphore`, `xQueue`, `EventGroup`, `esp_task_wdt`, `brownout`, `delay(`, `setSleep`, `portMUX` returns nothing. — local clones
- Benchmark harness (PlatformIO version, verbatim core) — [Clock-Your-Connectivity-Check/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp):
  ```cpp
  #include <WiFi.h>
  #define ITERATIONS 10000
  void log(uint64_t, uint64_t, uint64_t, uint64_t);
  void setup() {
      Serial.begin(115200);
      int cnt = 0;
      #define BENCHMARK 0     // adjust whenever you change the code beyond what you are testing
      ////////////////////// SETUP //////////////////////////
      bool dummy = false;     // we iterate on this variable in the LOOP below, then we print it so
                              // that the compiler doesn't take it be un-needed code
      // bool is_connect = esp_random() != 0;     // if you are going to test a boolean, don't give it a
                                                  // value the compiler can know ahead of time, like, "true"
      ///////////////////////////////////////////////////////
      uint64_t start = esp_cpu_get_ccount();  // <- get the start cycle count
      while (cnt++ < ITERATIONS) {
      ////////////////////// LOOP ///////////////////////////
          dummy = !dummy; // some meaningful action placed in the loop does that the compiler doesn't eliminate it
      ///////////////////////////////////////////////////////
      }
      uint64_t stop = esp_cpu_get_ccount();  // <- get the end cycle count
      Serial.print("\tdummy: ");
      Serial.print(dummy);        // we print here, so that the compiler believes it's operations above are meaningful
      log(start, stop, ITERATIONS, BENCHMARK);
  }
  void loop() {}
  ```
- `log()` computes `net_cycles = (stop - start) - benchmark`, `frequency = getCpuFrequencyMhz()`, `total_time = net_cycles / frequency` (µs) and `per iteration = total_time * 1000 / iterations` (ns). — [Clock-Your-Connectivity-Check/src/log.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/log.cpp)
- The Arduino-IDE copy uses `esp_cpu_get_cycle_count()` where the PlatformIO copy uses `esp_cpu_get_ccount()`; otherwise identical. — [clocker/clocker.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/clocker/clocker.ino)
- The harness as committed measures only the empty `dummy = !dummy` baseline; the `WiFi.status()` / `is_connected` variants that the video compares are not present in the repo (the `// bool is_connect = esp_random() != 0;` line is the only hint). The result is stated only in the GitHub description: "WiFi events provide a much faster way to check for WiFi." — [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp); [org repo list](https://github.com/OhioIoT-ESP32-WiFi-Examples)
- `loop()` in the `wifi_tools` sketches runs unthrottled (no `delay`/`yield`); rate limiting is done only inside `log_status()` and `reconnect()` via `millis()` timers. — [Final-Checklist/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/src/main.cpp), [wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/lib/wifi_tools/wifi_tools_debug.cpp)

### Inferences
- (Inference) The benchmark's numbers (cycles for `WiFi.status()==WL_CONNECTED` vs a bool) exist only in the video; the repo is a template for re-running the test.

### Gaps
- No watchdog, brownout, power-save, or task-priority guidance anywhere in the org.

---

## Exact arduino-esp32 core version, PlatformIO settings and board targets

### Takeaway
Every repo uses the same 4-line `platformio.ini` — `framework = arduino`, `platform = espressif32` (unpinned), `board = esp32dev`, `monitor_speed = 115200` — with no `platform_packages`, `build_flags`, `lib_deps`, partition or upload settings. No arduino-esp32 core version is stated anywhere; the Arduino-IDE sketches are the same code with the IDE's installed core.

### Cited Findings
- `platformio.ini` (identical in all five repos, verified with `diff`) — e.g. [Final-Checklist/platformio.ini](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/platformio.ini):
  ```ini
  [env:default]
  framework = arduino
  platform = espressif32
  board = esp32dev
  monitor_speed = 115200
  ```
- `.vscode/extensions.json` recommends `platformio.platformio-ide` and marks `ms-vscode.cpptools-extension-pack` unwanted; `.gitignore` excludes `.pio`, VS Code cache files and (Final only) `src/credentials.h`. — [Intro-To-Events/.vscode/extensions.json](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/.vscode/extensions.json), [Final-Checklist/.gitignore](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/.gitignore)
- Board target is only `esp32dev` (classic ESP32); no S2/S3/C3 environments. — all `platformio.ini`
- API-name split between the two toolchains: PlatformIO `src/main.cpp` uses `esp_cpu_get_ccount()`, Arduino `clocker.ino` uses `esp_cpu_get_cycle_count()`. — [Clock-Your-Connectivity-Check/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp), [clocker/clocker.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/clocker/clocker.ino)
- Event names used are the `ARDUINO_EVENT_*` form (arduino-esp32 ≥ 2.0.0), and `reference/reasons.txt` cites `libraries/WiFi/src/STA.cpp` as its source. — [Intro-To-Events/lib/wifi_tools/wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools_debug.cpp), [reference/reasons.txt](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/reference/reasons.txt)
- License: MIT ("Copyright (c) 2025 OhioIoT, LLC") in every repo; SPDX headers were removed from `wifi_tools` sources on 2025-09-16 ("lightened up the license declaration", "removed license headers from source files") but remain in the Clock repo. — `git log` of clones; [Clock-Your-Connectivity-Check/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp)

### Inferences
- (Inference) With `platform = espressif32` unpinned, the PlatformIO build resolves to the latest official `platformio/espressif32` platform, which ships arduino-esp32 2.0.x (ESP-IDF 4.4); the `esp_cpu_get_ccount()` name (ESP-IDF 4.x) in the PlatformIO file vs `esp_cpu_get_cycle_count()` (ESP-IDF 5.x) in the Arduino-IDE file is consistent with PlatformIO on core 2.x and Arduino IDE on core 3.x. The `STA.cpp` source cited in `reasons.txt` exists only in arduino-esp32 3.x, which also points to a 3.x core being consulted for the Arduino side. This split is inferred, not stated.

### Gaps
- No exact arduino-esp32 version, ESP-IDF version, PlatformIO platform version, or Arduino IDE board-manager version is recorded anywhere in the org.

---

## Every explanatory ("why") comment and README note found in the org, verbatim

### Takeaway
The org contains very few rationale comments; the complete list is below so nothing is lost. Everything else explanatory is in the videos.

### Cited Findings
- `// run the code that depends on the network` (placeholder in every sketch's `if (wifi_tools.is_connected)` block). — [Intro-To-Events/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/src/main.cpp)
- `// run your WiFi.reconnect() function` (Intro handler, DISCONNECTED case). — [Intro-To-Events/lib/wifi_tools/wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools.cpp)
- `// CHANGED AFTER VIDEO PUBLICATION.  SEE THE README.md` (four occurrences: `_should_reconnect` declaration, handler flag set, `_reconnect()` condition, `main.cpp` else-branch). — [Reconnect-The-Right-Way/lib/wifi_tools/wifi_tools.h](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.h), [wifi_tools.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/lib/wifi_tools/wifi_tools.cpp), [src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/src/main.cpp)
- README "Updates" 09-15-2025 and 09-19-2025 paragraphs (quoted in full in the reconnection section). — [Reconnect-The-Right-Way/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/README.md)
- `// use this when wifi_tools is in libraries/` and `// delete when wifi_tools is in libraries/` (include switching). — [Reconnect-The-Right-Way/wifi_lab/wifi_lab.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way/blob/main/wifi_lab/wifi_lab.ino)
- `// copy the lib/wifi_tools folder from this repo` / `// into the libraries/ folder in your Arduino folder`. — [Dont-Upload-Your-Credentials/wifi_lab/wifi_lab.ino](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials/blob/main/wifi_lab/wifi_lab.ino)
- Benchmark comments: `// adjust whenever you change the code beyond what you are testing`; `// we iterate on this variable in the LOOP below, then we print it so that the compiler doesn't take it be un-needed code`; `// if you are going to test a boolean, don't give it a value the compiler can know ahead of time, like, "true"`; `// some meaningful action placed in the loop does that the compiler doesn't eliminate it`; `// we print here, so that the compiler believes it's operations above are meaningful`; `// <- get the start cycle count` / `// <- get the end cycle count`. — [Clock-Your-Connectivity-Check/src/main.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check/blob/main/src/main.cpp)
- Numeric annotations in the loggers: `// 255`, `// 0` … `// 6` after each `WL_*` case and `// 0` … `// 8` after each `ARDUINO_EVENT_WIFI_*` case. — [Intro-To-Events/lib/wifi_tools/wifi_tools_debug.cpp](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/lib/wifi_tools/wifi_tools_debug.cpp)
- `WL_STOPPED = 254,    // obsolete` (copied enum comment). — [Intro-To-Events/reference/statuses.txt](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events/blob/main/reference/statuses.txt)
- README rationale lines: "This codebase is structrued as a fully ready PlatformIO project, so users can git pull and then immediately compile (after adding credentials)." — [Final-Checklist/README.md](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist/blob/main/README.md); "To turn off logging, delete/comment-out the `wifi_tools.log_events()` and `wifi_tools.log_status()` function calls." — same

### Inferences
- (Inference) None beyond those already listed; the comment corpus is exhaustively reproduced above.

### Gaps
- No comments explain `persistent(false)`, the first-disconnect skip, the choice of GOT_IP, the 10 s interval, or thread-safety.
