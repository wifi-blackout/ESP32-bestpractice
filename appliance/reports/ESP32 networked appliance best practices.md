# Put a USB peripheral on the network: an ESP32 appliance case study

A UPS with only a USB port is a small, concrete version of a common problem: the data you need is on a device that speaks USB, and you do not want to dedicate a computer to it. [My UPS Pal](https://github.com/aronreid/ups-to-esp32) is an ESP32-S3 board and ESP-IDF firmware that reads a USB HID UPS and serves it as a [Network UPS Tools](https://networkupstools.org/) (NUT) server on TCP 3493, with a web page, Prometheus metrics and optional Tailscale. It is a useful case study because it is not a demo: it has to recover from a wedged USB device, fit TLS and a userspace network stack into a small heap, update itself in a closet, and decide what to send home.

This note extracts the transferable practices. It is not a build guide, and nothing in it was built or run for this repository. Every project-specific claim is pinned to commit [`5f875f7`](https://github.com/aronreid/ups-to-esp32/tree/5f875f7d2f668cd6eab8013ebcae739b40b007dd) (2026-10-31). The author publishes the repository as a single squashed commit and replaces it on each release, so that commit is on no branch or tag; GitHub still serves it by hash (re-checked 2026-11-03), but a reader who finds the links dead should look at the nearest tags, `v0.17` (2026-10-25) before it and `v0.18-rc1` (2026-11-03) after it. The later commit adds an SNMP component and a development-board target and changes nothing this note relies on. The firmware is **GPL-3.0-or-later** and the Rev A hardware is **CERN-OHL-S v2**, so this note describes and links to the project rather than copying its code; see [Licensing and publication](#licensing-and-publication).

## How to read this note: evidence tags

| Tag | Meaning |
|---|---|
| **(p) Project** | A claim in the project's firmware source, configuration or documentation at commit `5f875f7`. The link goes to the exact file. |
| **(h) Hardware note** | A board, power or part claim from the project's hardware documentation. These are the designer's notes, not measurements made here. |
| **(e) External** | Checked against ESP-IDF, NUT or vendor documentation, with a link. |
| **(i) Inference** | A recommendation or interpretation from this repository, not a claim about the project. |

**What this note does not claim.** The project's measurements are the author's; they are not reproduced here. No NUT client, UPS or board was tested for this note. One project is also not a statistical sample: the practices below are worth considering because they solve real failure modes, not because every number will transfer to your hardware.

## The shape of the appliance

The project has one job: be a NUT server for a UPS that only speaks USB. That shapes everything else.

| Part | What it does |
|---|---|
| Board | ESP32-S3. Rev A uses a WROOM-1-N4 (4 MB flash, no PSRAM); Rev B uses a WROOM-1-N16R8 (16 MB flash, 8 MB PSRAM). |
| USB-A host port | Supplies switched, current-limited VBUS to the UPS. A UPS's USB port normally supplies no power itself. |
| USB-C port | Power, programming and serial console through a CH340C, with auto-reset. |
| Firmware | ESP-IDF 5.5.5. Reads USB HID Power Device reports, serves NUT, a web UI, `/metrics`, and optional Tailscale. |
| Storage | Two application slots for OTA. Rev B adds a large data partition for an outage log. |
| Display | Optional 0.96-inch I2C SSD1306. Off by default; the web page is the primary UI. |

**(p)** The project states five design rules that are worth adopting even if you never build a UPS bridge ([`docs/firmware.md#design-rules`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#design-rules)):

1. The web interface is the primary UI. No app, no serial console for normal use, no phone pairing.
2. No GPIO numbers outside the board component. A new board revision is a new block there.
3. **Absent is not zero.** A value the device does not report is `null` in JSON and absent from NUT, never `0.0`.
4. **Never require a physical reset.** Wi-Fi drops, unplugs and wedged devices are recovered in software.
5. If the optional display is fitted, it shows everything the LEDs show.

Rule 3 and rule 4 are the two that most often separate a demo from an appliance. The rest of this note shows how the project implements them.

## Practice 1: make staleness visible, and never let "no data" look like a healthy zero

A monitoring device has one dangerous failure mode: it keeps showing the last good number after the sensor has stopped answering. That is exactly the problem the project was built to solve, and it treats staleness as a first-class state.

**Per-report health, not one global flag. (p)** Each polled report keeps a count of consecutive misses and whether it has ever answered since the UPS attached ([`ups_task_link.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/ups_task_link.h)). A single missed read does not blank a value; five consecutive misses (about 10 seconds at a 2-second poll) mark the report stale and its values are dropped. A report that has never answered is treated differently from one that answered and then stopped: the first may simply not be implemented by that UPS, the second is a loss.

**Hold only what is safe to hold. (p)** Some UPSes emit an all-zero status for a minute or two after a self-test. Taking that at face value made `upsmon` shut hosts down on APC RS units (NUT issue #2104, cited by the project). The project's `status_hold()` keeps the previous status while a fresh read is exactly `UNKNOWN`, starts a per-UPS hold clock, and leaves the decision to give up to the caller. If the zeros persist past the hold window, the caller forces a real recovery. The function itself never gives up silently, and the comment says why: a status glitch should not become a shutdown.

**Absent stays absent. (p)** A value the UPS does not report produces `null` in `/api/status`, no `VAR` line in NUT, and no Prometheus series. The project's wording is direct: a missing series is honest, while a battery charge of zero pages someone. The same rule applies to the `ups.status` flags. If `ACPresent` is absent, `OL` is derived as "not discharging" rather than reported as off; if the UPS reports neither, the result is `OFF`, not a guess.

**Separate measured from inferred. (p)** Runtime is measured: the UPS reports `RunTimeToEmpty` in seconds. Power usually is not. Most consumer UPSes report `PercentLoad` and a nominal active power but no `ActivePower`, `ApparentPower` or `Current`, so watts can only be derived from load percentage times nominal power. The project publishes that derived figure in its JSON with an `estimated` flag, and refuses to publish it as the measured NUT variable `ups.realpower`. The reason is the same as rule 3: a Home Assistant user cannot tell a metered watt from an inferred one, and will make capacity decisions on it.

**Expose the bridge's own health separately. (p)** The Prometheus output follows `nut_exporter` names for the UPS, then adds a separate `ups_esp32_` family for the board: `ups_attached`, `build_info`, `uptime_seconds`, `crashes_total`, `heap_free_bytes`, `heap_min_free_bytes`, `wifi_rssi_dbm` and `nut_clients` ([`docs/firmware.md#prometheus-metrics`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#prometheus-metrics)). That is the right split: the UPS's telemetry and the bridge's health are different questions, and an alert on "UPS not attached" should not be modelled as a UPS reading.

**Apply it (i).**

- Store `value`, `timestamp` and `quality` together. A bare float is not a reading.
- Drop a value only after a deliberate number of misses; one missed poll is normal.
- Show "unknown" or "stale 42 s" in the UI. Do not show the last value as if it were current.
- Keep last-known values only with an explicit age, and make the age visible to the consumer.
- Expose a separate health endpoint or metric family. Do not encode "UPS unplugged" as a UPS status flag that means something else.
- Never turn a missing value into zero, and never compute a derived value and publish it under the measured name.

## Practice 2: build a recovery ladder, not a retry loop

The project's second design rule is "never require a physical reset". That is implemented as a ladder with bounded escalation, not a single reconnect call.

**The normal attach sequence. (p)** On attach, the board turns on VBUS, waits 500 ms for the UPS to settle, enumerates it, reads the string descriptors, reads and parses the HID report descriptor, applies known quirks, then polls every 2 seconds ([`docs/firmware.md#usb-hid-acquisition`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#usb-hid-acquisition)). The 500 ms settle is not decorative: a UPS's USB interface can be unpowered until the host supplies VBUS, and hot-plug transients are real.

**Recover a wedged device once per wedge. (p)** After five consecutive failed polls, `ups_hid_recover` drops VBUS for 2 seconds and re-enumerates. Crucially, that fires **once** per wedge, not on every cycle. A UPS that is simply unplugged therefore does not sit in a power-cycling loop. The switch is a real hardware control (an AP2171W load switch on Rev A), not a software reset, because some USB bridge chips ignore software resets until they see a physical disconnect.

**Guard the boot loop. (p)** A UPS that trips an assert inside ESP-IDF's USB host driver can reboot the board every couple of seconds. The board then cannot be reached, cannot report what is wrong, and cannot install the update that fixes it. The project counts crashes in RTC memory, and only counts a crash if a UPS was attached less than 120 seconds before it. After three such crashes in a row it still enumerates the UPS, so the page can say what it is and the descriptor can be sent to the developer, but it never polls it. After five it does not start USB at all and switches VBUS off. Any clean restart, a page-triggered retry, or a power cycle forgets the count and tries again ([`usb_guard.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/usb_guard.h)).

**Watch the task, not just the device. (p)** `ups_task` stamps a millisecond counter at the top of every loop. The supervisor restarts the board if the counter stops advancing beyond a limit. The comparison is wrap-safe: two 32-bit values, difference taken modulo 2^32, so the 49-day wrap does not matter. This catches a task stuck inside a driver call, which a per-device timeout would miss.

**Number request/answer pairs. (p)** Requests to the USB task share one answer queue. A caller that times out (for example, a 5-second command while a poll is parked) leaves its request behind, and the task answers it later. Before answers carried a sequence number, the next caller could take that late answer as its own: a quiet request "succeeded" while USB was still live, and the outage log or an update then wrote flash while the interrupt pipe was running, which is a known crash pattern. Now every request gets a number, the task echoes it, and a caller skips answers that are not its own ([`ups_task_link.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/ups_task_link.h)).

**One owner for the USB event pump. (p)** Commands run on the polling task. A command arriving on the web server's task is queued and executed between polls, because both control transfers and the event pump belong to one task. This is a general rule: a USB host client has one event loop, and everything that touches it must agree who is pumping.

**Apply it (i).** A useful ladder for any unattended peripheral:

| Step | Trigger | Action | Bound |
|---|---|---|---|
| 1 | One missed read | Keep the value, record the miss | No action |
| 2 | N missed reads | Mark the value stale, drop it from outputs | Per-report counter |
| 3 | M consecutive failures | Reset the link (power-cycle VBUS, re-open the bus) | Once per wedge |
| 4 | Task heartbeat stops | Restart the task or the board | Watchdog |
| 5 | Repeated crashes with the device attached | Enter a safe mode: enumerate and report, do not poll | RTC counter |
| 6 | Still failing | Stay reachable, keep the update path alive, say what is wrong | Never brick |

The ordering matters: recover locally before rebooting, and never let recovery make the device unreachable. A board that reboots forever is less useful than a board that reports "the UPS is not answering".

## Practice 3: parse the device, do not profile the model

The project's most reusable USB lesson is that a HID device's useful values are often not in its input reports.

**Feature reports are the source of truth. (p)** Most of the UPS values the project needs arrive through `GET_REPORT(Feature)` control transfers. Espressif's `esp_hid` host component is oriented toward input reports and will not fetch them, so the project issues control transfers directly against `usb_host`. Input reports do arrive for some status changes, but they are handled as an optimisation, not as the source of truth ([`docs/firmware.md#usb-hid-acquisition`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#usb-hid-acquisition)). If your library only exposes "input report arrived", check whether the device actually publishes its state as Feature reports before you build on it.

**Collections disambiguate repeated usages. (p)** A usage's meaning depends on its enclosing collection. `Voltage` (0x84:0x30) appears three times on an APC Back-UPS: under input, battery and power summary. A bare usage lookup cannot tell input voltage from battery voltage. The parser keeps a collection stack and records the nearest significant enclosing collection with each field; the wrapper collections `UPS` and `PresentStatus` are skipped. The project reports 20 standard NUT variables and 11 status bits from one APC descriptor, plus about 10 vendor usages with no NUT equivalent, published raw ([`docs/firmware.md#pass-through-policy`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#pass-through-policy)).

**Scale by the descriptor's unit exponent. (p)** A HID field's real value is `raw * 10^(unit_exponent - unit_offset)`, where the offset comes from the HID Unit field: `2*length_exp + 3*mass_exp`, because HID's SI Linear system measures in centimetres and grams rather than metres and kilograms. That gives 7 for volts and watts and 0 for amps, seconds, hertz and dimensionless values. On the APC capture, one report declares exponent 7 (raw volts) and another declares exponent 5 (centivolts), and both decode correctly. This is the generic explanation for values arriving as `1230` or `12.3` instead of `123`, and it is why no vendor profile is needed for that case.

**Quirks are keyed on identity, not model strings. (p)** Some CyberPower models declare a wrong exponent for output voltage, giving 1230 or 12.3 where the real value is 123. NUT's `cps-hid` subdriver patches this at runtime, and so does the project's `hid_apply_quirks`, keyed on VID and usage rather than on a model string. A model string is a label; the VID and the descriptor are what the device actually is.

**Capabilities come from the descriptor. (p)** At enumeration, `discover_caps` looks each writable usage up in the parsed descriptor and sets a bit. A command whose bit is clear returns "not supported", and the web UI never draws its button. A UPS that supports none gets a page that says so, through the same code path. Nothing is assumed from the model name.

**Writes are read-modify-write. (p)** A feature report can carry several fields; on the APC, report 21 holds the shutdown delay next to its neighbours. Writing a freshly zeroed buffer would clobber them. Reading first costs one control transfer and means a beeper command cannot accidentally set a shutdown timer.

**The write table and the read table are not the same. (p)** NUT's `usbhid-ups` writes 1/2/3 for quick/deep/abort, but reads 0 "No test", 1 "Done and passed", 2 "Done with warning", 3 "Done with error", 4 "Aborted", 5 "In progress", 6 "No test initiated". An idle APC returns 6; read through the write table, that would look like an error. A status page that calls a healthy battery failed is worse than one that says nothing.

**Guard destructive commands with the device's own state. (p)** A deep battery test runs the battery down; one APC went from 100% to 22% in 40 minutes. The project refuses a deep test unless the battery reads at least 99.5% (a full reading, with rounding absorbed), and allows it when the UPS does not report charge at all, because there is nothing to judge by and blocking on data the device never had would be wrong ([`test_guard.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/test_guard.h)).

**Publish everything, but only in the right channel. (p)** The parser discovers every Power Device and Battery System field; nothing is filtered on the way in. NUT gets standard names, because that is the namespace clients parse. `/api/descriptor` returns the UPS's report descriptor byte for byte, so nothing the UPS says is lost and it can be decoded off the board. That is a good support pattern: a standard view for clients, a raw view for diagnosis.

**Apply it (i).**

- Prefer a descriptor-driven parser over a table of model names.
- Track the enclosing collection for any usage that can repeat.
- Apply the HID unit exponent; do not hard-code a scale factor per model.
- Key quirks on VID/PID plus usage, and document why each exists.
- Discover capabilities before offering commands.
- Read-modify-write any shared feature report.
- Keep separate enums for what you write and what you read back.
- Expose the raw descriptor for support, even if your normal API is clean.

## Practice 4: serve the protocol your consumers already speak

The project could have invented a JSON API and written a Home Assistant integration. Instead it implements a subset of NUT's line protocol. That is why Home Assistant, Synology, TrueNAS, unRAID, Proxmox, `upsmon`, `upsc` and Prometheus can use it without a new plugin.

**Why not port NUT itself? (p)** NUT's driver calls `fork`, `chroot`, `setuid` and `opendir`, links libusb, and publishes to `upsd` through a Unix socket under a state directory. ESP-IDF has tasks rather than processes, lwIP has no `AF_UNIX`, and the USB stack is Espressif's own. Porting it would mean replacing the process model, the IPC, the config parsing and the USB layer; implementing the protocol is the smaller job, and the data model is already in NUT's vocabulary ([`docs/firmware.md#being-a-nut-server-without-nut`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#being-a-nut-server-without-nut)).

**Implement the subset clients actually use. (p)** The server answers `VER`, `NETVER`/`PROTVER`, `HELP`, `LIST UPS`, `LIST VAR`, `LIST RW`, `LIST CMD`, `LIST CLIENT`, `GET VAR`, `GET DESC`, `GET UPSDESC`, `GET CMDDESC`, `GET NUMLOGINS`, `USERNAME`, `PASSWORD`, `LOGIN`, `LOGOUT`, `INSTCMD`, `SET VAR` and `STARTTLS`. Home Assistant issues `LIST UPS` then `LIST VAR` and little else; `upsmon` additionally expects `LOGIN` and `GET NUMLOGINS` to answer coherently. Unknown input gets NUT's own error vocabulary (`ERR UNKNOWN-UPS`, `ERR VAR-NOT-SUPPORTED`, `ERR CMD-NOT-SUPPORTED`), because a client that receives an error it does not recognise behaves worse than one that receives a refusal it does.

**Make the two views unable to disagree. (p)** `LIST CMD` advertises only the commands the attached UPS actually implements, from the same capability bits that drive the web UI. `GET VAR` is answered by searching the string `LIST VAR` builds, so the two cannot disagree about which variables exist. A variable the UPS does not report is absent, not zero.

**Separate reading from writing. (p)** The whole web page is behind the login, but NUT's `LIST`/`GET` and `/metrics` stay open, like `upsd` and a Prometheus exporter. NUT's writes (`INSTCMD`, `SET VAR`) need the login and are refused in `upsd`'s words and order. `USERNAME` and `PASSWORD` always answer `OK` and are checked only when a write asks for them, so a monitor that volunteers credentials and only reads is never refused. Passwords are stored salted and hashed (4,096 rounds of SHA-256, in hardware on the S3), five wrong passwords from one address lock that address out for a minute, and 25 from anywhere lock the board for a minute.

**Check the Origin on every POST. (p)** Otherwise any web page open anywhere on the LAN could post `load.off` to the board in the background. Scripts send no `Origin` and are unaffected. The page's data also needs the token or HTTP Basic, so the whole UI is behind the login, not just the buttons.

**Name metrics for the ecosystem. (p)** `/metrics` uses `nut_exporter`'s names, so dashboards and alerts written against it work when Prometheus scrapes the board directly. Status flags are exported as `network_ups_tools_ups_status{flag="OL"}` with each flag present as 0 or 1. Only the seven flags this firmware can set are exported; exporting flags it can never set would leave permanently zero series that look like real data.

**Apply it (i).**

- Pick the protocol your consumers already speak. A standard subset plus correct errors is usually less work than a bespoke API plus clients.
- Implement the subset real clients use, and test with those clients, not only with `curl`.
- Use the standard vocabulary for names. Invented names are ignored by clients that parse the standard.
- Derive `LIST`/`GET` answers from one source so they cannot disagree.
- Keep reads open and writes authenticated if that is the convention; do not invent a different boundary.
- Check `Origin` on browser-facing POSTs.
- Name metrics for the existing exporter when one exists.

## Practice 5: spend PSRAM deliberately, and know what must stay internal

The project's move from a no-PSRAM board to an N16R8 was driven by Tailscale, but the memory discipline applies to any ESP32 appliance running TLS, a web server and a userspace network stack.

**The measurements. (p)** The update check is the deepest dip: a TLS handshake to GitHub plus the release response took internal heap from 203 KB to 132 KB (v0.08, measured). On the first Rev B board, the three-UPS hub build with Tailscale left 5–20 KB of internal RAM free, and once 100 bytes; without Tailscale it left 95 KB. The project's conclusion is not "PSRAM fixes it" but "move the right things to PSRAM and keep the rest internal".

**The placement rules. (p)** Rev B enables octal PSRAM at 80 MHz, maps it into the heap, and then:

| Setting | What it moves | Why |
|---|---|---|
| `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL=4096` | Allocations of 4 KB or less prefer internal RAM | DMA buffers and the Wi-Fi driver's hot paths want internal RAM. The project started at 16 KB and reduced it after measuring. |
| `CONFIG_MBEDTLS_EXTERNAL_MEM_ALLOC` | mbedTLS buffers | TLS record buffers and handshake state are tens of KB and do not need internal RAM. |
| `CONFIG_SPIRAM_TRY_ALLOCATE_WIFI_LWIP` | Wi-Fi and lwIP receive buffers | Up to 32 × 1.6 KB of receive buffers; moving TLS alone still left internal RAM at 2 KB when Tailscale and UPS traffic burst together. |
| `CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY` | `.bss` of lwIP, net80211 and the Wi-Fi PHY/pp libraries | Static variables only; hot paths are unchanged. |
| `CONFIG_FREERTOS_TASK_CREATE_ALLOW_EXT_MEM` | Task stacks, when created with `xTaskCreateStatic()` | mDNS and other tasks can use PSRAM stacks. |
| `CONFIG_MDNS_TASK_CREATE_FROM_SPIRAM`, `CONFIG_MDNS_MEMORY_ALLOC_SPIRAM` | mDNS task stack and allocations | mDNS is not on the hot path. |
| `CONFIG_ESP32S3_DATA_CACHE_32KB` | Bigger data cache (Rev B only) | PSRAM is cached on Rev B; Rev A uses 16 KB because its cache only holds internal RAM. |

The project also caps Wi-Fi buffers (`STATIC_RX=10`, `RX_BA_WIN=6`, `STATIC_TX=8`), raises `LWIP_MAX_SOCKETS` to 24 for the HTTPS server plus NUT, and turns off the Wi-Fi IRAM-speed options to reclaim internal RAM. It places non-ISR FreeRTOS, heap and ringbuffer code in flash, because the only `IRAM_ATTR` in the firmware is the crash-log panic wrapper. It enables mbedTLS dynamic buffers and frees the handshake configuration and CA data as soon as the handshake completes. Task stacks are trimmed from measured deepest use with over 1 KB spare ([`sdkconfig.defaults`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/sdkconfig.defaults), [`sdkconfig.defaults.revb`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/sdkconfig.defaults.revb)).

**The constraints that do not go away. (e)** ESP-IDF's external RAM documentation is explicit ([external RAM, v5.5](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-guides/external-ram.html#restrictions)):

- When the flash cache is disabled, external RAM is inaccessible. Any read or write from an ISR or a flash-write path that runs with the cache off must touch internal RAM only.
- DMA transaction descriptors cannot be placed in PSRAM. DMA to PSRAM is possible but bandwidth is limited.
- Task stacks are internal by default. `CONFIG_FREERTOS_TASK_CREATE_ALLOW_EXT_MEM` only helps when the stack is allocated from external memory and passed to `xTaskCreateStatic()`.
- `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL` is a preference, not a guarantee: if the preferred pool has no room, the allocator tries the other. A large allocation can still land in internal RAM, and a "small" allocation can still land in PSRAM under pressure.

**A useful split. (i)**

| Keep internal | Can move to PSRAM |
|---|---|
| DMA buffers and descriptors | TLS record buffers and handshake state |
| Wi-Fi driver hot paths and ISR data | Wi-Fi/lwIP receive buffers (with the project's caveats) |
| Data touched while the flash cache is off | mDNS task stack and allocations |
| Small, hot allocations | `.bss` of lwIP, net80211 and PHY libraries |
| Task stacks that must never page | Task stacks created with `xTaskCreateStatic()` from PSRAM |

**Apply it (i).**

- Measure free and minimum-free internal heap under the worst-case overlap, not at idle.
- Decide what must stay internal before enabling PSRAM; enabling it is not a plan.
- Move TLS first, then Wi-Fi/lwIP buffers, then `.bss`, then task stacks.
- Keep small allocations internal with `SPIRAM_MALLOC_ALWAYSINTERNAL`; tune the threshold from measurements.
- Never put ISR-accessible data or DMA descriptors in PSRAM.
- Re-check the generated `sdkconfig` after a build; a setting in a defaults file is not proof that the binary used it.

## Practice 6: earn an OTA rollback, and do not trust a filename

An unattended device in a closet cannot be recovered with a cable, so the update path has to be conservative. The project's rules are a good template.

**One source of updates. (p)** Images come from the repository's GitHub **releases**, not from a branch and not from a file the owner uploads. A release is a deliberate act with a tag on it, so publishing one is the only thing that can move a device. There are two separate consents: noticing a release is opt-in and then every 12 hours; installing is **never** automatic on the production channel ([`docs/firmware.md#firmware-update`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#firmware-update)). The debug and dev channels can install automatically, because they exist to run release candidates on real hardware before a release is made.

**Check what the image says about itself. (p)** The asset name is `ups-adaptor-<target>.bin`, but the filename is not trusted. Every image declares its board in its app descriptor's project name (`ups-adaptor-reva`, `ups-adaptor-revb`, and so on). The client reads the incoming descriptor and refuses anything that is not its own name **before writing a byte** to the other slot. A refused tag is remembered for the rest of the boot, so the periodic check stops offering an install button for a file that cannot be installed, but it is not persisted: the usual fix is to re-upload the asset under the same tag, and a memory that survived a reboot would keep refusing the corrected file. An explicit "check now" clears it.

**Sign the update even without hardware secure boot. (p)** The name check stops a wrong board's image; it does not stop someone who can publish a release, for example with a stolen GitHub token. The project enables ESP-IDF's "signed app verification without hardware secure boot": RSA-3072, the Secure Boot v2 block format, with `CONFIG_SECURE_SIGNED_ON_UPDATE_NO_SECURE_BOOT` so `esp_ota_end()` checks the signature. The key is not in the repository, not in CI and not burned into an eFuse; it lives on the project owner's computer. A signed image ends with a 4 KB signature sector. When an update finishes downloading, `esp_ota_end()` reads the signature block of the **running** app and trusts the key in its first block. The new image's first block must carry that same key, and the signature must verify. If either fails, the boot slot is not changed and the board keeps running.

**Know the limits. (e)** ESP-IDF documents this mode as a chain of trust from the running app to the new one, not as hardware secure boot ([signed app verification](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/security/secure-boot-v2.html#signed-app-verification-without-hardware-secure-boot)). It does not protect against an attacker with write access to flash; the running app's signature is assumed valid, not verified at boot; only the first public key counts; and a build from source without the overlay has no check and accepts updates by name alone. The project's own summary is honest: a board running a release accepts only images signed with the project's key, a USB cable can always flash anything, and if the key is lost there is no over-the-air path back for those boards.

**Rollback is earned, not assumed. (p)** A freshly installed image boots on trial and reverts unless it confirms itself. Confirming on Wi-Fi association is not enough: a device can boot, associate and die on its first request. The project requires five minutes of uptime **and** three served HTTP requests. That is a much better proxy for "the thing actually works" than a single network event. The two app slots and the settings outside the app partitions mean a failed update does not take the Wi-Fi details or the login with it.

**Apply it (i).**

- Use a release channel with deliberate tags, not a branch head or a user-uploaded file.
- Check a machine-readable descriptor, not just the filename.
- Sign updates unless you have a better chain of trust; understand that signed-update-without-secure-boot is not tamper-proof against flash access.
- Make install a human decision on production devices.
- Define rollback evidence that includes the service you care about, not just "it booted" or "Wi-Fi associated".
- Keep a cable recovery path and document what loses the ability to use it.
- Remember the key-loss case: one key and no rotation path is a support problem waiting to happen.

**Anti-patterns.**

- Trusting `firmware.bin` because the release page says it is for your board.
- Auto-installing on a device that controls power to something.
- Rolling back on "associated to Wi-Fi" alone.
- Putting the signing key in CI because it is convenient.
- Assuming signed updates make up for the absence of flash encryption.

## Practice 7: separate support telemetry from product analytics

The project sells a board, so it has a check-in. The useful part is not the existence of telemetry; it is the split between "help me support this device" and "help me understand my users".

**The check-in. (p)** On by default: a hardware ID, firmware version, uptime and the reason for the last restart. The page says so, and one click turns it off. It runs at the lowest priority, backs off if the server is slow or unreachable, and the board behaves exactly the same either way ([`docs/privacy.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/privacy.md)).

**The diagnostic upload is narrower than it sounds. (p)** When a UPS is attached but cannot be read for five minutes, and check-in is on, the board sends that UPS's USB report descriptor once: how that model talks, plus its make, model and USB ID. No readings, no serial number, nothing about the network. The web page also has a "send my UPS info to the developer" button that sends the same thing whenever it is pressed, even with check-in off. For an APC Smart-UPS whose voltages are read over Modbus, that button also sends a capture of the Modbus conversation, which includes readings; with anonymous stats ticked, the board sends one such capture by itself once per boot.

**Anonymous stats are opt-in. (p)** Tick the box and the board also shares the UPS's make and model, its readings, Wi-Fi signal and free memory. Untick it and what was kept is deleted. The database schema is in the repository, so a user can see exactly what is stored, and the board's key is a publishable key that can only call the heartbeat function.

**The security page is equally direct. (p)** The board does not encrypt flash or require signed firmware at boot, so anyone with a cable can read the Wi-Fi password in plain text, the login hash, and on Rev B the Tailscale key until the board has joined the tailnet, plus the board identity and HTTPS keys. The project says so and explains the trade-off: flash encryption and secure boot are permanent and tie the board to one key, which conflicts with "the boards are meant to be yours". That is a defensible choice for a hobbyist device, but it must be stated, not hidden.

**Apply it (i).**

- Separate **liveness/support** telemetry from **product analytics**. They have different defaults and different data.
- Default support telemetry on only if it is disclosed, one-click off, and does not change behaviour when off. If you do not need it, default it off.
- Never bundle an identifier with readings. Send the descriptor or the debug artefact, not the household's data.
- Make the manual "send diagnostics" path explicit and available even when automatic check-in is off.
- Publish the schema and the least-privilege key, not just a prose promise.
- State the physical-access threat model. "No flash encryption" is a choice; say what it exposes.
- Document retention and deletion, and make "untick" actually delete what was kept.

## Practice 8: the hardware details that decide whether it works

The firmware gets the attention, but several of the project's most expensive lessons are board-level.

**The USB host must supply VBUS. (h)** A UPS's USB port normally sources no power. The board is the host, so it must provide VBUS, and it does so through an AP2171W load switch with current limiting and reverse-current blocking ([`docs/firmware.md#usb-hid-acquisition`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md#usb-hid-acquisition)). A UPS interface draws far less than the switch's 1.5 A typical limit; the limit is a fault limit, not an operating one ([`docs/hardware.md#power-tree`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/hardware.md#power-tree)). The project calls the missing host-supplied VBUS the single most common reason a build like this never enumerates.

**The regulator's dropout can look like a firmware bug. (h)** USB may deliver as little as 4.75 V at the port; a thin metre of cable at half an amp costs another 200 mV, and the fuse and trace take their share, leaving about 4.5 V at the regulator. The AP2114H drops 450 mV, leaving about 760 mV of headroom. An AMS1117 in the same package drops 1,200 mV and would sit at the edge of regulation, falling out on every Wi-Fi transmit burst. That presents as random resets that look like a firmware bug. The project explicitly says not to substitute the AMS1117.

**Bulk capacitance is bracketed, not guessed. (h)** The 100 µF capacitor on the switched VBUS is between two failure modes. Below about 90 µF, hot-plugging a UPS whose interface carries the 10 µF the USB specification allows drags VBUS under the 4.4 V a host must hold by charge sharing alone; at 22 µF it collapses to 3.4 V. Above about 180 µF, charging the capacitor through the switch's 0.6 ms controlled rise exceeds the switch's current limit, so it limits on its own output capacitor and flags a fault at every power-on. The chosen 100 µF part is the same as another 1206 capacitor on the board, so it costs no extra BOM line.

**USB-C is not "just 5 V". (author's forum retrospective, not in the repository)** The author's retrospective says USB-C was the source of several burned boards: he wanted both USB PD and dumb USB-C chargers to work, over-engineered the coupling and added the wrong resistors, and concluded he should have stuck with the reference designs. The board uses a CH340C for programming and console, which he says was fine; the problem was the USB-C front end, not the UART bridge. The transferable rule is boring: start from the vendor's reference schematic, and test with the cheapest charger you expect users to own.

**The OLED header is a trap. (h)** Rev A's J3 is wired **3V3, GND, SDA, SCL** from pin 1. Most 0.96-inch SSD1306 modules are labelled **GND, VCC, SCL, SDA**, so a module seated by its own labels gets 3.3 V on its ground pin and is destroyed. The project's documentation is blunt about it. There are two safe paths: buy a VCC-first module, or cross the power pair with four jumpers. Rev B's J3 reads GND, 3V3, SCL, SDA, the order the common modules use, so it is safe there. The firmware side is equally specific: the plain Rev A build leaves the display off because it cannot know which way round the module is wired; a separate `reva-oled` build swaps SDA and SCL and has its own OTA target, so a plain Rev A board can never be offered it.

**The display has two more traps. (h)** 1.3-inch modules are frequently SH1106, not SSD1306; SH1106 has a 132-column RAM with the 128-pixel panel offset by 2, so an SSD1306 driver renders it shifted and wrapped. Some modules are strapped for address 0x3D instead of 0x3C. The firmware probes 0x3C, logs a warning if nothing answers, and treats an absent display as a warning rather than a failure.

**The display covers the LEDs, so it must repeat them. (p)** A module in J3 sits over both status LEDs. The firmware therefore draws every `board_status_t` state on the screen, and every state that lights the red LED is drawn in reverse. `status_text()` switches with no default, so a missing state is a `-Wswitch` error under IDF's `-Werror=all`, and the project's documentation says a host-side test checks the same from source (the test scripts it names are not in the published tree; see below). If you put a display over your indicators, make the display a superset, not a replacement.

**Burn-in is a real closet problem. (p)** An OLED showing the same rows for months burns them in. After five minutes with no state change the screen dims to minimum contrast, and every two minutes all text shifts one pixel sideways through a 0–3 pixel cycle, so no column stays lit forever. Any state change restores full brightness, and nothing dims while an alarm is showing.

**The antenna keep-out drives the board outline. (h)** The WROOM-1's PCB antenna overhangs the board, with no copper on either layer beneath it and nothing metallic within roughly 15 mm. That is the dominant layout constraint, and getting it wrong produces a board that works on a desk and badly inside a closet near metal. Both USB connectors are on the same short edge, away from the antenna, so one case wall carries both openings. The case is plastic at the antenna end, including screws and inserts.

**The expansion header is deliberately simple. (h)** J5 is a 7-pin 2.54 mm male header: 3V3, 5V, GND, and four GPIOs. It is on the left edge so a case can expose it without cutting near the antenna or the connectors. The hardware notes warn not to feed 5 V into J5 while USB-C is plugged in: the two 5 V sources are in parallel with no ORing diode, and one supply is pushed into the other. That is the kind of warning that belongs in the documentation and, ideally, on the silkscreen.

**Apply it (i).**

- If your device is a USB host, supply and switch VBUS; do not assume the peripheral powers itself.
- Check regulator dropout against the worst-case cable and fuse drop, not the nominal 5 V.
- Bracket bulk capacitance against both hot-plug droop and switch current limit.
- Start USB-C from the reference design; test the chargers your users actually own.
- Put connector pin order on the silkscreen and in the manual. A display header that can destroy a module is a design defect, not a user error.
- If a display covers indicators, repeat every indicator state on the display.
- Separate firmware targets for display variants, with separate OTA names, so a board cannot receive a build for the wrong wiring.
- Respect the antenna keep-out; it is a mechanical constraint, not a layout preference.
- Document back-feed hazards such as two 5 V sources in parallel.

## If you build it on Arduino instead

This repository's other guides target the Arduino framework, so it is worth being explicit about what transfers. The project uses ESP-IDF for two reasons: control over where memory goes, and IDF's own USB host stack. Arduino-esp32 3.3.12 bundles ESP-IDF 5.5, so the same chip and much of the same stack are available, but the wrappers are not identical.

| Area | What the project does in ESP-IDF | What changes in Arduino 3.3.12 | What to do |
|---|---|---|---|
| USB host HID | `usb_host` directly, including `GET_REPORT(Feature)` control transfers | The core's `USBHost`/`USBHostHIDDevice` exposes input reports (`onReport`), can start OUT/control transfers from `serviceFromHostTask()`, and has a `SET_REPORT` completion callback. It does **not** wrap a feature-report read. TinyUSB itself provides `tuh_hid_get_report()` ([`USBHostHID.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/USB/src/USBHostHID.h), [TinyUSB `hid_host.h`](https://github.com/hathach/tinyusb/blob/master/src/class/hid/hid_host.h)). | If your device needs Feature reports, plan to call `tuh_hid_get_report()` yourself under the host task's threading rules, or use IDF's `usb_host` as the project does. |
| PSRAM placement | Per-target `sdkconfig.defaults` files and `heap_caps` | The core exposes PSRAM and `heap_caps_malloc`, but moving Wi-Fi/lwIP/TLS buffers is an sdkconfig change, and prebuilt Arduino libraries may not expose every IDF option. | Check the generated `sdkconfig` after a build. If you need the project's exact placement, use ESP-IDF as a component or a custom build; do not assume a sketch-level flag did it. |
| Signed OTA | `esp_https_ota` + Secure Boot v2 signed-app options | The core's `Update` class has an optional `installSignature(UpdaterVerifyClass*)` hook under `UPDATE_SIGN`, which is a separate mechanism, not Secure Boot v2 block verification ([`Update.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Update/src/Update.h)). | Use the IDF OTA APIs if you want the project's chain of trust, or verify the signature block yourself before setting the boot partition. |
| NUT, web UI, metrics | lwIP sockets, HTTP server, text exposition | Plain sockets and web servers work the same. | The protocol and health practices transfer directly. |
| Health, recovery, privacy | Task heartbeat, RTC crash counter, per-report counters | The same patterns work; RTC memory and watchdog APIs are available through IDF. | Keep the ladder and the "absent is not zero" rule. |

**(i)** The practical summary: the appliance-level practices (staleness, recovery, protocol, OTA policy, privacy) are framework-independent. The USB feature-report gap and the exact PSRAM placement are the two places where the Arduino wrapper may cost you time. Budget for them before choosing the framework.

## Licensing and publication

**(p)** The project separates three things that are often lumped together:

- Firmware: **GPL-3.0-or-later**.
- Rev A hardware: **CERN-OHL-S v2** (schematic, layout, BOM, case).
- Rev B hardware: **not published**.
- The name and logo are trademarks, not covered by either licence.

The README also discloses that Claude Code wrote most of the firmware and documentation under the author's review. That is a useful norm: if a project is substantially AI-assisted, say so, and keep the human review claim specific.

**For this repository (i).** The guides here are MIT-licensed. GPL-3.0 code cannot be copied into an MIT-licensed repository, so this note describes the project and links to the pinned source. Short quoted phrases are attributed. If you want to reuse the firmware, the GPL's source-availability obligations apply to distribution; if you want to reuse the hardware, read CERN-OHL-S v2, which is a reciprocal hardware licence with its own notice requirements.

**Apply it (i).**

- Choose the firmware, hardware and trademark licences separately and before publishing.
- Keep the BOM and substitution warnings with the hardware licence; they are part of the design.
- Document third-party components and their licences (NUT, MicroLink, wireguard-lwip, ESP-IDF).
- Do not relicense someone else's code by putting it in your repository.
- If you describe rather than copy, link to a pinned commit and say what you did not verify.

## Pre-flight checklist

| Area | Check |
|---|---|
| Health | Every reading has a timestamp and a quality. Missing values are `null`/absent, never zero. A separate health endpoint or metric family exists. |
| Staleness | A per-report miss counter drops values after a deliberate number of misses. Last-known values are labelled with their age. |
| Recovery | There is a ladder: retry, reset the link, restart the task/board, safe mode. Recovery is bounded and does not make the device unreachable. |
| USB | VBUS is supplied and switched if you are the host. There is a settle delay. A wedged device can be re-enumerated. |
| Parsing | Repeated usages are disambiguated by collection. Unit exponents are applied. Quirks are keyed on VID/PID and usage. Capabilities come from the descriptor. |
| Protocol | You implement the subset real clients use, with the standard error vocabulary. `LIST`/`GET` cannot disagree. Reads and writes have a deliberate auth boundary. |
| Memory | Worst-case internal heap is measured with TLS and network traffic overlapping. DMA, ISR and cache-off data stay internal. PSRAM settings are verified in the generated `sdkconfig`. |
| OTA | Updates come from a release channel. The image descriptor is checked before writing. Install is explicit on production. Rollback requires uptime and served work, not just association. |
| Security | Update signatures are checked if the threat model includes a compromised release channel. The physical-access exposure is documented. |
| Privacy | Support telemetry and analytics are separate. Defaults are disclosed. Identifiers are not bundled with readings. The schema and key permissions are public. |
| Hardware | Regulator dropout, bulk capacitance, connector pin order, antenna keep-out and back-feed hazards are documented. |
| Licensing | Firmware, hardware and trademarks have separate terms. Third-party notices are complete. |

## Common mistakes to avoid

- Showing the last good value after the device has stopped answering, with no age or stale marker.
- Treating "not reported" as zero, especially for battery charge and load.
- Power-cycling a USB device on every failed poll, so an unplugged device sits in a reset loop.
- Letting a device that crashes the USB driver reboot the board forever, making the board unreachable.
- Assuming a HID device's state is in its input reports; many Power Devices publish it only as Feature reports.
- Keying parsing on the model string instead of the descriptor and VID/PID.
- Writing a feature report from a zeroed buffer and clobbering adjacent fields.
- Using the write enum to decode a read value (the test-status trap).
- Inventing a protocol instead of serving the one your consumers already speak.
- Exporting every status flag a standard exporter knows, including ones your device can never set.
- Trusting a firmware filename instead of the image descriptor.
- Auto-installing on a device that controls power, or rolling back on Wi-Fi association alone.
- Putting the signing key in CI because it is convenient.
- Enabling PSRAM and assuming everything is safely placed; ISR data, DMA descriptors and cache-off paths are not.
- Bundling a hardware ID with readings and calling it anonymous.
- Putting a display over status LEDs without repeating every LED state.
- Seating an OLED module by its own labels when the header pin order differs.
- Feeding the expansion header's 5 V while USB-C is plugged in.

## What this note did not verify

- The project was not built, flashed or run for this note.
- The published tree holds no test scripts or tools: `tools/` contains one CSV, while the documentation and source comments name some twenty `tools/test/test_*.py` host tests plus `gen-vartab.py`, `decode-hid.py`, `signing.py` and `pack-fab.sh`. Every "tested on the host" statement above is therefore the project's claim, and the pure-C headers it points at exist but their tests do not.
- The author's Reddit retrospective (USB-C front end, burned boards) is a forum post, not repository content, and was not re-read for this note.
- No UPS, NUT client, Home Assistant instance, Prometheus server or Tailscale network was tested.
- The project's memory numbers, timing numbers and field reports are the author's measurements, not independent measurements.
- NUT issue #2104 is cited as the project cites it; the NUT issue itself was not re-read for this note.
- The Arduino-side statements are based on reading arduino-esp32 3.3.12 source at commit `94afccf` and TinyUSB's host HID header. They were not tested on hardware.
- The hardware notes are the designer's design notes. They are not a substitute for a datasheet, a thermal measurement or an EMC test.
- The project's Rev B hardware is not published, so only Rev A board claims can be checked against a design.

## Sources

Project, pinned to commit [`5f875f7d2f668cd6eab8013ebcae739b40b007dd`](https://github.com/aronreid/ups-to-esp32/tree/5f875f7d2f668cd6eab8013ebcae739b40b007dd):

| Source | Used for |
|---|---|
| [`README.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/README.md) | Product scope, specifications, licences, client compatibility, AI disclosure |
| [`docs/firmware.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/firmware.md) | Design rules, USB HID, NUT subset, login, commands, metrics, Wi-Fi, OTA |
| [`SECURITY.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/SECURITY.md) | Threat model, flash exposure, signed updates |
| [`docs/privacy.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/privacy.md) | Check-in, diagnostic upload, anonymous stats |
| [`docs/hardware.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/hardware.md) | Power tree, regulator, bulk capacitance, OLED header, layout |
| [`docs/rev-a.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/rev-a.md) | Rev A board, display warning, case |
| [`docs/updates.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/docs/updates.md) | Release assets, update flow, signed updates, channels |
| [`firmware/sdkconfig.defaults`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/sdkconfig.defaults) | Shared ESP-IDF config, watchdog, OTA, mbedTLS, IRAM |
| [`firmware/sdkconfig.defaults.revb`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/sdkconfig.defaults.revb) | PSRAM, Wi-Fi/lwIP, mbedTLS, mDNS, socket caps |
| [`firmware/sdkconfig.defaults.tailscale`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/sdkconfig.defaults.tailscale) | Tailscale memory and stack settings |
| [`status_hold.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/status_hold.h) | Holding status through an all-zero glitch |
| [`ups_task_link.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/ups_task_link.h) | Per-report health, task heartbeat, numbered request/answer |
| [`usb_guard.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/usb_guard.h) | Crash-loop guard in RTC memory |
| [`test_guard.h`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/ups_hid/include/test_guard.h) | Deep-test charge guard |
| [`firmware/components/tailnet/README.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/firmware/components/tailnet/README.md) | Tailscale memory, key handling, DERP TLS, threading |
| [`.github/workflows/ci.yml`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/.github/workflows/ci.yml) | ESP-IDF 5.5.5 build matrix, board-target checks |

External:

| Source | Used for |
|---|---|
| [ESP-IDF v5.5: Support for External RAM](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-guides/external-ram.html) | PSRAM restrictions, cache-off access, DMA, task stacks, `.bss` placement |
| [ESP-IDF v5.5: Secure Boot v2](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/security/secure-boot-v2.html) | Signed app verification without hardware secure boot, signature block, key limits |
| [NUT documentation](https://networkupstools.org/documentation.html) | NUT protocol and vocabulary |
| [arduino-esp32 3.3.12 `USBHostHID.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/USB/src/USBHostHID.h) | Arduino host HID wrapper: input reports, `SET_REPORT`, no feature-report wrapper |
| [TinyUSB `hid_host.h`](https://github.com/hathach/tinyusb/blob/master/src/class/hid/hid_host.h) | `tuh_hid_get_report()` / `tuh_hid_set_report()` |
| [arduino-esp32 3.3.12 `Update.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Update/src/Update.h) | `installSignature()` hook under `UPDATE_SIGN` |
| [Author's Reddit retrospective](https://www.reddit.com/r/esp32/search/?q=Made%20an%20open%20source%20ESP32%20board%20that%20puts%20your%20UPS%20on%20the%20network&restrict_sr=1) | USB-C and product retrospective (r/esp32) |

**Related guides in this repository:** [ESP32 WiFi best practices](../../wifi/reports/ESP32%20WiFi%20best%20practices.md) for reconnect and provisioning, [ESP32 GUI best practices](../../GUI/reports/ESP32%20GUI%20best%20practices.md) for display burn-in and redraw-on-change, and the [ESP8266 small display note](../../GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md) for the no-PSRAM memory budget.
