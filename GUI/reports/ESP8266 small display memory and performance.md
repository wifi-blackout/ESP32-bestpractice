# ESP8266 with a small SPI panel: where the 80 KB go, and how to keep TLS, a web server and a 240x240 display in it

This is the ESP8266 companion to the [ESP32 GUI guide](ESP32%20GUI%20best%20practices.md). That guide draws into a screen-sized sprite in PSRAM. The ESP8266 has no PSRAM and 80 KiB of data RAM in total, of which the SDK, lwIP and the libraries take about a third as static data before `setup()` runs, so a 240x240 16-bit framebuffer (115 KB) is out of the question and every kilobyte has to be argued for. The project behind this note is a meeting countdown on a GeekMagic SmallTV Ultra (ESP-12 module, 4 MB flash, 240x240 ST7789-class panel, no USB data): it draws a progress ring, large digits and a two-line title with TFT_eSPI, serves a small web UI, signs in to Microsoft 365 with the OAuth device-code flow and fetches a calendar over TLS. Getting TLS to work next to the display and the web server was the hard part, and most of this note is about that.

The short version:

- **Draw straight to the panel and redraw only what changed.** A "what is on screen" struct, text padding to erase the previous value, arcs drawn with the background colour: no framebuffer, no sprites, about 30 ms of SPI for a full redraw and nothing for an idle second.
- **TLS to a server that does not support the max-fragment-length extension (Microsoft's two endpoints here) needs about 27 KB of free heap, with one 16.7 KB block among it.** Such a server may send 16 KB TLS records, so BearSSL's 16 KB receive buffer is non-negotiable. Budget that first; everything else fits around it or does not fit at all.
- **Three things bought the room:** root certificates in the filesystem behind `BearSSL::CertStore` instead of a resident list (7 KB), a second 18 KB heap carved from unused instruction RAM for buffers that only the CPU touches byte-wise (the access token, request bodies, request headers), and string literals moved to flash.
- **Expose memory over HTTP.** A board without serial pads cannot tell you why a request failed; one status line with free heap, largest block and the last request's result did.

## How to read this note

Every non-obvious claim carries a tag:

- **(s) source does.** Verified by reading the ESP8266 Arduino core at version **3.1.2** (PlatformIO package `framework-arduinoespressif8266 3.30102.0`, platform `espressif8266 4.2.1`) or **TFT_eSPI 2.5.43** (tag `V2.5.43`, commit `6ae4c97`). Line numbers are from those installed copies, which are the tagged releases, so the GitHub links at the same tags should match exactly.
- **(m) measured.** Measured on the private field project described above, on one unit, on 2026-10-26, with `xtensa-lx106-elf-size`, `xtensa-lx106-elf-nm` and the firmware's own `ESP.getFreeHeap()` / `ESP.getMaxFreeBlockSize()` reported over HTTP. One board, one firmware: the numbers show the shape of the problem, not constants for yours.
- **(h) hardware or vendor.** Datasheets, the core's documentation, or what the vendor firmware was observed to do.
- **unverified** means exactly that.

## Practice 1: no framebuffer; keep a "shown" struct and redraw only the difference

**What.** Draw directly to the panel. Keep a small struct with what is currently on screen (digits as a string, caption pointers, ring angle as an integer, title, status flag). On every tick, compare the new view with it and draw only the fields that differ.

**Why.** 240x240x2 bytes is 115,200 bytes; the sketch has about 40 KB of heap left after WiFi **(m)**. The ESP32 guide's sprite approach is simply unavailable. Without a framebuffer, "redraw on change" is not an optimisation but the only way to avoid tearing and flicker: anything you draw is visible immediately.

**How.**
- Text: `setTextPadding(width)` before `drawString()` makes TFT_eSPI fill the padding area around the new text with the background colour, erasing the old value in the same call, but only when a background colour is set with `setTextColor(fg, bg)` that differs from the foreground: the fill is skipped otherwise **(s)** ([TFT_eSPI.cpp:5662-5682](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L5662-L5682)). Size the padding to the widest value the field can show (`textWidth("00:00", 6)` for the digits), and keep it inside any shape it sits in: the padding rectangle is a plain fill and will cut a notch out of a ring behind it.
- Arcs: `drawArc(x, y, r, ir, startAngle, endAngle, colour, bgColour)` draws the value arc and the remaining "track" arc as two calls, both with the background colour as the anti-aliasing background. Quantise the fraction to whole degrees and redraw only when the integer angle or the colour changes: a one-hour countdown then redraws the ring at most 360 times instead of once a second.
- Blocks of text that reflow (a wrapped title): clear the band with one `fillRect()` and redraw both lines, and put a `static_assert` on the geometry so the band can never overlap the ring (the ring's anti-aliased edge is one pixel past its radius).
- Fonts: TFT_eSPI's built-in fonts and the GFX free fonts are `PROGMEM` tables, read from flash as they are drawn **(s)** (`Fonts/Font16.c`, `Fonts/GFXFF/FreeSansBold9pt7b.h`). Loading them costs no RAM; smooth fonts (`.vlw`) would, and were not needed.

## Practice 2: pages and literals live in flash; `.rodata` is RAM on this chip

**What.** Put web pages in `PROGMEM` and serve them with `send_P()`. Wrap log and message literals in `F()` / `PSTR()` and use `printf_P()`. Measure `.rodata` per object file before and after.

**Why.** On the ESP8266, unlike the ESP32, the linker places `.rodata` in data RAM **(s)** (the `size -A` output puts it at `0x3FFE8xxx`, the DRAM range). Every `Serial.printf("…")` format string and every `server.send(400, "text/plain", "…")` message is RAM for the life of the sketch. The field project's application files held 5.4 KB of such literals **(m)**; moving the `Serial` and web-server ones to flash in one mechanical pass took `.rodata` from 7,256 to 5,952 bytes (1.3 KB), and the 2.5 KB configuration page costs nothing because it is a `PROGMEM` raw string literal.

**How.**
```cpp
static const char CONFIG_PAGE[] PROGMEM = R"HTML(<!doctype html>…)HTML";
server.send_P(200, "text/html", CONFIG_PAGE);
Serial.printf_P(PSTR("HTTPS %s: heap %u, block %u\n"), url.c_str(), ESP.getFreeHeap(), ESP.getMaxFreeBlockSize());
server.send(400, "text/plain", F("tenant and client must be GUIDs\n"));
```
To see where the RAM goes:
```sh
# per section
xtensa-lx106-elf-size -A .pio/build/<env>/firmware.elf | grep -E '^\.(data|rodata|bss|text1)'
# which object files own .rodata
for o in $(find .pio/build/<env> -name '*.o'); do echo "$(xtensa-lx106-elf-size -A $o | awk '/^\.rodata/ {s+=$2} END {print s+0}') $o"; done | sort -rn | head
# the biggest static objects
xtensa-lx106-elf-nm -S -C --size-sort firmware.elf | grep -iE ' [bd] ' | tail -20
```
Expect the SDK and lwIP to own most of `.bss` (a 1.7 KB `g_ic`, DNS and ARP tables, the event queue); the sketch's own objects were about 2.3 KB of the 28.6 KB here **(m)**, and they show up by name.

## Practice 3: budget TLS before anything else, and check the budget the way BearSSL allocates

**What.** Before adding a web server, a filesystem or a certificate list, work out what one TLS connection needs and keep that much free. Then guard each request with a check that mirrors the library's allocations: the largest free block must hold the receive buffer, the total must hold the set.

**Why.** `BearSSL::WiFiClientSecure` allocates, per connection, a receive buffer, a send buffer, the client context and the X.509 context as separate blocks **(s)** ([WiFiClientSecureBearSSL.cpp](https://github.com/esp8266/Arduino/blob/3.1.2/libraries/ESP8266WiFi/src/WiFiClientSecureBearSSL.cpp): `_alloc_iobuf()` for each buffer, `std::make_shared<br_x509_minimal_context>()` for the context). With `setBufferSizes(16384, 512)` that is 16,384 + 325 and 512 + 85 bytes for the buffers (`BR_SSL_BUFSIZE_INPUT`/`OUTPUT` overheads) and 3,408 + 3,064 for the contexts (`sizeof` on the bundled BearSSL headers): about 23.8 KB, plus what happens after the connect (the trust anchor the certificate store loads, HTTPClient's copy of the request headers, the response header lines). The field project adds 3,072 bytes for that tail and uses 27 KB as the total and 16.7 KB as the single-block requirement **(m)**. The 3,072 is an empirical margin that held on the unit, not a derivation: from source, the anchor load alone can peak at about 4.5 KB for a 1.4 KB root (the DER is read and copied, then a 1,124-byte decoder context and the key and name copies come on top), and the margin only works because the send buffer and the header strings land in the second heap on this build (Practice 5). Size it from your largest root if you have no second heap.

Can the receive buffer be smaller? Only if the server agrees to the TLS max-fragment-length extension; BearSSL will fail on any record larger than its buffer. Check before you hope:
```sh
openssl s_client -connect login.microsoftonline.com:443 -servername login.microsoftonline.com -tls1_2 -maxfraglen 4096 -tlsextdebug </dev/null
```
(`-tls1_2`, because BearSSL speaks TLS 1.2 at most and current OpenSSL would otherwise negotiate 1.3.) Neither `login.microsoftonline.com` nor `graph.microsoft.com` returned the extension for any size from 512 to 4096 **(m)**, so the 16 KB buffer stays. `probeMaxFragmentLength()` in the core does the same check from the device.

Two guard mistakes, both made in the field project before it worked **(m)**:
- Checking only the total: the guard passed with 26.7 KB free, the connect allocated 23.8 KB, and the certificate store's anchor allocation then failed inside the handshake and reset the board.
- Checking only the largest block against the total: with 32 KB free but fragmented into a 24 KB block, every request was refused, although the buffer needs only 16.7 KB of it.

**How.**
```cpp
size_t tlsHeapNeeded(size_t headerBytes) {
    const size_t iobuf = (16384 + 325) + (512 + 85);   // receive and send buffers, with BearSSL overhead
    const size_t contexts = 3408 + 3064;               // br_ssl_client_context, br_x509_minimal_context
    const size_t later = 3072;                         // trust anchor + HTTPClient's header strings, after the guard
    return iobuf + contexts + headerBytes + later;
}
bool tlsHeapOk(size_t freeHeap, size_t maxBlock, size_t headerBytes) {
    return maxBlock >= 16384 + 325 + 64 && freeHeap >= tlsHeapNeeded(headerBytes);   // 64: allocator header and shared_ptr control block
}
// in the request helper, after http.begin() and addHeader() and before GET/POST:
if (!tlsHeapOk(ESP.getFreeHeap(), ESP.getMaxFreeBlockSize(), url.length() + bearerLen + 400)) return HTTPS_NO_HEAP;
```
A refusal is a logged number and a retry; an allocation failure inside BearSSL is a reset. Also take the BearSSL stack thunk once at boot (`stack_thunk_add_ref()` from `StackThunk.h`), while the heap is still empty, so its 6 KB never competes with a connection later.

## Practice 4: root certificates in the filesystem behind `BearSSL::CertStore`, not a resident `X509List`

**What.** Keep the root certificates as an `ar` archive of DER files in LittleFS and hand it to `BearSSL::CertStore`. Ship the archive inside the firmware as a `PROGMEM` array and copy it into the filesystem at boot if it is missing or a different size, so the image stays self-contained.

**Why.** `BearSSL::X509List` built from five PEM roots kept about 7 KB on the heap for the life of the sketch **(m)**: 4,962 bytes of DER plus the parsed trust-anchor structures. `CertStore` keeps nothing of the certificates in RAM between connections: its index (a 40-byte entry per root, a SHA-256 of the subject plus offset and length, `CertStoreBearSSL.h:64-69`) is a file it reopens per lookup, and during a handshake it decodes only the one root the server's chain asks for, then frees it **(s)** ([CertStoreBearSSL.cpp:174-232](https://github.com/esp8266/Arduino/blob/3.1.2/libraries/ESP8266WiFi/src/CertStoreBearSSL.cpp#L174-L232), `findHashedTA` / `freeHashedTA`). That turned the field project's first refused request into an HTTP 200.

**How.** The archive is plain UNIX `ar` ("`!<arch>\n`" then 60-byte headers, one DER file per root); `initCertStore()` rebuilds the index file from it on every boot. A 30-line Python script turns the PEM header you already have into `certs_ar.h`:
```python
hdr = f"{name:<16}{0:<12}{0:<6}{0:<6}{'100644':<8}{len(data):<10}`\n".encode()   # 60 bytes
```
```cpp
static BearSSL::CertStore certStore;
// after LittleFS.begin(): copy CERTS_AR (PROGMEM) to /certs.ar in 256-byte chunks with memcpy_P if the
// file is absent or its size differs, then
const int roots = certStore.initCertStore(LittleFS, PSTR("/certs.idx"), PSTR("/certs.ar"));
…
client.setCertStore(&certStore);   // instead of client.setTrustAnchors(&x509list)
```
Which roots: read the chain the server actually sends (`openssl s_client -showcerts`) and include every root the operator says it may rotate to; the archive costs flash, not RAM, so five roots are fine.

## Practice 5: lend unused instruction RAM to a second heap, for buffers only the CPU touches byte-wise

**What.** Build with `-D PIO_FRAMEWORK_ARDUINO_MMU_CACHE16_IRAM48_SECHEAP_SHARED`. The flash cache shrinks from 32 KB to 16 KB, IRAM grows to 48 KB, and whatever the sketch's IRAM code does not use becomes a second `umm_malloc` heap. Allocate the big, rarely-touched strings there with a `HeapSelectIram` scope.

**Why.** The field project's IRAM code is 30,176 bytes (`.text` + `.text1`); the heap starts 32 bytes past `_text_end`, 8-byte aligned, and runs to the 48 KiB mark, which left 18,928 bytes after the allocator's own header **(m)**. Moving the 4 KB access-token buffer, the 1.3 KB device-code struct, the token-request bodies (the refresh token alone is 1.5 to 4 KB url-encoded) and HTTPClient's request headers (a 2.5 KB bearer header for Graph) there took static RAM from 40,204 to 36,188 bytes and left 33 KB of data heap after the application started, against 18 KB before any of this work **(m)**. Sign-in, token renewal and the calendar fetch then all succeeded on the unit.

The rules that make it safe **(s)**:
- Byte and 16-bit access to IRAM is not native; the core installs an exception handler that emulates such loads and stores ([core_esp8266_non32xfer.cpp](https://github.com/esp8266/Arduino/blob/3.1.2/cores/esp8266/core_esp8266_non32xfer.cpp)). It works, and it is slow: use the second heap for data that is read or written once per request, not for anything in a tight loop, and never for a buffer an interrupt handler or DMA touches.
- The core itself puts BearSSL's I/O buffers in the second heap when they fit and in DRAM otherwise: `_alloc_iobuf()` tries `HeapSelectIram` first and falls back to `HeapSelectDram` ([WiFiClientSecureBearSSL.cpp:1110-1119](https://github.com/esp8266/Arduino/blob/3.1.2/libraries/ESP8266WiFi/src/WiFiClientSecureBearSSL.cpp#L1110-L1119)), regardless of which heap you have selected. On the field project the 597-byte send buffer lands in IRAM and the 16.7 KB receive buffer falls back to DRAM only because the token buffer already occupies IRAM; on a sketch with more free IRAM the receive buffer would go there and be served through the emulation. The contexts and the trust anchor are different: they are allocated with a throwing `new` from the *selected* heap and abort when it is full, and `umm_malloc` never falls back to the other heap on its own. That is why the connect must run with the default heap selected, and why the DRAM guard over-counts by whatever the core places in IRAM.
- `free()` and `realloc()` find the right heap from the pointer's address ([umm_malloc.cpp:667-686](https://github.com/esp8266/Arduino/blob/3.1.2/cores/esp8266/umm_malloc/umm_malloc.cpp#L667-L686) and the same rule in `umm_realloc`, `umm_get_ptr_context`), so objects allocated in a scope can be freed anywhere, and a `String` created inside a scope stays in IRAM for its whole life: later growth reallocates in the same heap, and fails with no fallback if IRAM is full. Keep such strings small or finish building them inside the scope.
- The SDK's own allocations are forced to DRAM regardless of the selected heap ([heap.cpp:351-379](https://github.com/esp8266/Arduino/blob/3.1.2/cores/esp8266/heap.cpp#L351-L379)).
- `ESP.getFreeHeap()` reports the heap currently selected; read it once inside a `HeapSelectIram` scope to see the second heap.
- PlatformIO overrides raw `-DMMU_IRAM_SIZE=… -DMMU_ICACHE_SIZE=…` flags: its framework script appends its own defaults after yours with a warning ([platformio-build.py:293-349](https://github.com/esp8266/Arduino/blob/3.1.2/tools/platformio-build.py#L293-L349)); add `-DMMU_IRAM_HEAP` as well and the core fails to compile `umm_init_iram`, because `mmu_sec_heap()` only exists when IRAM is larger than 32 KB. Use the named option above, or `PIO_FRAMEWORK_ARDUINO_MMU_CUSTOM` with your own flags.

The cost is the halved flash cache: code that lives in flash (most of a sketch, including BearSSL and TFT_eSPI) misses the cache more often. The field project noticed nothing on a once-per-second redraw and a handshake every few minutes, but the slowdown was not measured (**unverified**); a frame-rate-bound sketch should measure before and after.

**How.**
```cpp
#include <umm_malloc/umm_heap_select.h>

static char* accessToken = nullptr;
{
    HeapSelectIram ephemeral;
    accessToken = (char*)malloc(ACCESS_TOKEN_MAX);
}
if (!accessToken) accessToken = (char*)malloc(ACCESS_TOKEN_MAX);   // a build without the second heap

String body;
{
    HeapSelectIram ephemeral;        // the url-encoded refresh token: not DRAM
    appendField(body, "grant_type", "refresh_token");
    appendFieldFromFile(body, "refresh_token", "/rt.txt");
}
postToken(body);                     // BearSSL allocates in DRAM here
```
and in the HTTPS helper, around `http.begin()` and the `addHeader()` calls only:
```cpp
{
    HeapSelectIram ephemeral;        // URL parts and the 2.5 KB bearer header
    if (!http.begin(client, url)) return HTTPS_BEGIN_FAILED;
    if (bearer) http.addHeader("Authorization", String("Bearer ") + bearer);
}
// guard, then http.GET() / http.POST() with the default heap
```

## Practice 6: stream what is large; keep structures alive only while they are in use

**What.** Never hold a token twice. Keep the refresh token only in a file and url-encode it into the request body in 32-byte chunks. Parse JSON responses straight from the TLS stream with an ArduinoJson filter, so the body is never buffered. Allocate the device-code struct on first use and delete it when the state machine leaves the sign-in state.

**Why.** A refresh token is 1.5 to 4 KB; a file copy, a RAM copy and a url-encoded copy would be three of them in a request whose TLS side already needs 24 KB. The calendar response can run to tens of kilobytes, far more than will ever fit; reading it through a filter (`doc["value"][0]["subject"]` and friends) keeps the parse at the size of what you keep.

**How.** `HTTPClient::getStream()` with `useHTTP10(true)` (so the body is not chunked) feeds `deserializeJson(doc, stream, DeserializationOption::Filter(filter))` directly; write the one field that must persist (a rotated refresh token) to a temporary file as it is parsed and rename it over the old one. Keep the access token in RAM (Practice 5) because every calendar request needs it.

## Practice 7: expose memory and the last result over HTTP, because the serial pads are not there when it matters

**What.** Give the sketch one `GET /` that answers with a single line: WiFi stage, free heap, largest free block, second heap, sketch size, reset reason, the sign-in state, the last request's result (HTTP status or your negative error code) and what the application holds. Have the web page that drives a flow show the numeric reason when a request fails.

**Why.** On a case with no USB data lines, the only diagnostics are over the network. Every finding above was made from that one line: 18 KB free before the certificate store, 28 KB after, 33 KB with the second heap, a 24 KB largest block against a 27 KB single-block guard, and resets that showed as `reset: Exception` in a loop **(m)**. It costs a `snprintf`.

**How.**
```cpp
uint32_t iram = 0;
{ HeapSelectIram ephemeral; iram = ESP.getFreeHeap(); }
snprintf(out, sizeof(out), "%s  heap %u  block %u  iram %u  sketch %u  reset: %s  auth %s  last %d",
         HOSTNAME, ESP.getFreeHeap(), ESP.getMaxFreeBlockSize(), iram, ESP.getSketchSize(),
         ESP.getResetReason().c_str(), authStateName(), lastHttpsResult);
```
Put the same `last` number in the JSON your page polls, with a legend for the negative codes. If the status line is unauthenticated, as the field project's is, it must carry sizes and codes only: never a token, a user code, an account name or a tenant ID.

## Practice 8: the panel is part of the memory and quality budget too

Three things about the panel itself that affected the choices above, from the same unit **(m)** unless marked:

- **Drive it the vendor's way.** The stock firmware's initialisation sequence (porch, VCOM, gamma tables, `MADCTL 0x00` = RGB order) was recovered from its binary and reproduced byte for byte; TFT_eSPI's generic ST7789 defaults also work, but match the vendor when you can read it. The vendor clocks SPI at 40 MHz; the build uses 27 MHz, the value in TFT_eSPI's stock `User_Setup.h` (with `USER_SETUP_LOADED` and no `SPI_FREQUENCY`, the library would default to 20 MHz, `TFT_eSPI.h:121-122`).
- **Design the palette for what the panel can show.** Shown the same test image, the vendor firmware rendered dark greys as pale teal and a grey ramp as white from the third step, exactly as the new firmware did: the panel lifts its dark end and nothing in the driver changes that. A pure black background and red-tinted dark neutrals (`0x3a2c2c` for a ring track instead of `0x161d25`) look right; mid greys do not. Do this check before touching registers: it saved a round of guessing.
- **Keep the bottom rows free.** The case bezel hides about ten rows at the bottom of this panel; a `KEEPOUT_BOTTOM` constant and a `static_assert` on the title position keep text out of it.
- **Reading registers back is a one-shot.** The panel's data-out is not wired to MISO on this board; reads come back on the shared data line with a bit-banged clock, and because chip select is held low only one register can be read per hardware reset (**h**, this board). Do not design a bring-up flow around repeated read-back.

## Reference tables

### Where the RAM went, full build (m)

| Item | Size | Note |
|---|---|---|
| Data RAM total | 81,920 B | DRAM |
| Static RAM (`.data` + `.rodata` + `.bss`) | 36,188 B | was 41,508 B before Practices 2 and 5; `.bss` is 28,608 B, of which the sketch's own objects are ~2.3 KB |
| of which `.rodata` | 5,952 B | was 7,256 B; the sketch's own literals were 5.4 KB |
| Free heap after WiFi, before the application | ~40 KB | |
| Free heap after LittleFS, certificate store, stack thunk, SNTP | ~33 KB | was ~18 KB with a resident `X509List` and the token static |
| Largest free block while signed in and polling the web page | 21–24 KB | total 31–32 KB; fragmentation from web and TCP buffers |
| TLS total need (guard) | 26,850 B + headers | receive buffer alone needs one 16,773 B block |
| Second heap (IRAM) at boot | 18,928 B | 48 KiB IRAM minus 30,176 B of IRAM code, 32 B gap, alignment and the allocator header |
| Second heap in use while signed in | ~4.1 KB | the access token; device code and bodies come and go |
| Root certificates | 4,962 B DER, 5,272 B as the `ar` archive | five roots; ~7 KB resident as `X509List`, nothing resident as `CertStore` (its index is a file) |
| Web server + HTTP updater | ~22.5 KB flash, ~0.5 KB static RAM | measured on a minimal sketch with and without them |

### What goes where (s, m)

| Data | Where | Why |
|---|---|---|
| Fonts, HTML pages, certificate archive, format strings | flash (`PROGMEM`, `F()`, `PSTR()`) | read once per use; `.rodata` would be RAM |
| Access token, device-code struct, request bodies, request headers | IRAM second heap | large, touched byte-wise a few times per request |
| BearSSL contexts and trust anchor, lwIP, SDK | data RAM | contexts come from the selected heap (keep it the default); the SDK is forced there |
| BearSSL I/O buffers | second heap if they fit, else data RAM | the core's own preference, not yours |
| Refresh token | LittleFS only | streamed into the body in 32-byte chunks |
| Root certificates | LittleFS (`/certs.ar`), one anchor at a time in RAM | `CertStore` |
| What is on screen | a struct of about 120 bytes | redraw on change |

## Pre-flight checklist

- A free-heap and largest-block figure, read over HTTP, for the idle sketch and for the moment just before a TLS connect. **(m)**
- `tlsHeapOk()` (or equivalent) in front of every TLS request: block ≥ receive buffer, total ≥ the set plus what the handshake allocates after the guard. **(s)**
- The server's max-fragment-length support checked with `openssl -maxfraglen` before relying on a smaller receive buffer. **(m)**
- Root certificates as `CertStore` in the filesystem; the archive embedded in the firmware and copied at boot. **(s)**
- `PIO_FRAMEWORK_ARDUINO_MMU_CACHE16_IRAM48_SECHEAP_SHARED` with `HeapSelectIram` only around your own byte-access allocations, never around the TLS connect (the contexts abort when the selected heap is full; the core places the I/O buffers itself). **(s)**
- `.rodata` per object measured; pages in `PROGMEM`; literals in `F()` / `PSTR()`. **(m)**
- No framebuffer, no sprite: a "shown" struct, `setTextPadding()` sized to the widest value and inside any surrounding shape, arcs redrawn only on a whole-degree change. **(s, m)**
- Vendor initialisation sequence reproduced; palette checked against the vendor firmware with the same test image; bezel keep-out asserted. **(m)**
- The stack thunk taken at boot, the device-code struct freed when sign-in ends, the refresh token streamed from its file. **(m)**

## Common mistakes to avoid

- Guarding TLS on total free heap alone, or on largest block alone. The first resets the board inside the handshake; the second refuses requests that would have worked. **(m)**
- Keeping an `X509List` of several roots resident for the life of the sketch. Seven kilobytes, for a lookup that happens once per connection. **(m)**
- Passing `-DMMU_*` flags to PlatformIO directly. They are overridden and the core fails to build. **(s)**
- Running the TLS connect inside a `HeapSelectIram` scope, or putting anything an ISR or DMA touches on the IRAM heap. **(s)**
- Assuming the first TLS request works because the host tests pass. The field project's HTTPS path had never run on hardware until the configuration page needed it, and it failed on heap. **(m)**
- Text padding wider than the shape behind it: the fill notches the ring. **(s)**
- Guessing at panel registers before showing the vendor firmware the same image. **(m)**
- Logging tokens, device codes or request bodies to debug memory problems. Log sizes and results. **(m)**

## Sources

- ESP8266 Arduino core 3.1.2: `libraries/ESP8266WiFi/src/WiFiClientSecureBearSSL.cpp`, `CertStoreBearSSL.cpp/.h`, `cores/esp8266/umm_malloc/umm_malloc.cpp`, `umm_heap_select.h`, `core_esp8266_non32xfer.cpp`, `heap.cpp`, `mmu_iram.h`, `StackThunk.h`, `tools/platformio-build.py`. https://github.com/esp8266/Arduino/tree/3.1.2
- TFT_eSPI 2.5.43 (`6ae4c97`): `TFT_eSPI.cpp` text padding, `drawArc`; `Fonts/`. https://github.com/Bodmer/TFT_eSPI/tree/V2.5.43
- BearSSL, as bundled with the core: buffer sizing and the max-fragment-length extension. https://bearssl.org/api1.html
- OpenSSL `s_client -maxfraglen` and `-showcerts` for the server-side checks.
- The field measurements: a private meeting-countdown firmware for the GeekMagic SmallTV Ultra (ESP-12, 4 MB flash, 240x240 ST7789-class panel), one unit, 2026-10-26.
