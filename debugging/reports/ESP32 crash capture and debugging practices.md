# ESP32 crash capture and debugging practices

Field notes from one ESP32-S3 appliance, a NerdMiner_v2 fork on a LilyGo T-Display S3 AMOLED, written up in the form of the other guides in this repository. The device mines around the clock, is reachable over Wi-Fi and USB, and rebooted on its own seven times in three days without leaving a usable record. Getting from "it reboots" to a captured, symbolized, reproducible crash took the steps below. Each practice says what to do, why, and how, and tags its evidence.

## How to read this guide

| Tag | Meaning |
|---|---|
| (b) | Verified by reading pinned core or SDK source: arduino-esp32 2.0.14 (framework-arduinoespressif32 3.20014.231204) on ESP-IDF 4.4.6, prebuilt `esp32s3/qio_opi` sdkconfig |
| (e) | Espressif documentation or tool behaviour |
| (f) | Measured in the field on the NerdMiner fork (a private fork of NerdMiner_v2, builds wb6 to wb11, 2026-10-24 to 2026-11-03) |
| (i) | Inference or recommendation from this write-up |

Versions matter here. arduino-esp32 3.x moved to ESP-IDF 5.x, where the panic handler, core-dump format and `esp_task_wdt` API changed. The mechanisms below exist on both, but check line references and API names against your core before relying on them.

Host tools used: PlatformIO 6 with `tool-esptoolpy` 4.5.1, esptool 5.6.0 in a separate venv, `esp-coredump` 1.15.0, `xtensa-esp32s3-elf-gdb` and `-addr2line` from the PlatformIO toolchain packages, macOS 15.

## Practice 1: record why the chip reset and what the previous run looked like

**What.** At every boot, read `esp_reset_reason()` and the ROM reset codes for both CPUs, pair them with a snapshot of the previous run, and append the pair to a small ring in NVS. Keep the snapshot in `RTC_NOINIT_ATTR` memory, refreshed about once a second from a task that already runs periodically: uptime, wall-clock time, free and minimum heap, Wi-Fi status, and one application health number (here the hash rate).

**Why.** RTC slow memory survives software, watchdog and panic resets but not power loss, so a missing snapshot, read together with a power-on reset reason, tells you the board lost power (b); on its own it only says no valid snapshot was retained, which a first boot or a second reset before the next refresh also produces. Guard the snapshot with a magic word and clear it once it has been read at boot: `RTC_NOINIT_ATTR` memory is not initialised on power-on either, so without the magic a power-on reads SRAM noise as a snapshot, and without the clear a second reset before the first refresh re-reports the old one (i). The ring turns "it rebooted sometime last night" into a dated list with the cause. (f) On this device the ring showed seven interrupt-watchdog resets between 2026-11-01 and 2026-11-03, after runs of 1.5 to 21 hours, every one with Wi-Fi connected, 170 KB free heap and normal hash rate. That moved leaks, a dropped Wi-Fi link and the pool to the bottom of the list before any other tool was involved (not off it: a free-heap figure says nothing about fragmentation or a stack overflow, and a connected link says nothing about the driver's interrupt path). It also showed which reboots were deliberate: an OTA shows as "software restart", a USB replug as "power-on" with no snapshot.

**How.** Ten entries is enough. Print the newest entry at boot so the serial log carries it, and expose the whole ring over whatever console you have. Convert the snapshot's epoch to local time when printing; the raw snapshot should stay UTC.

```
[RESET] boot #25: interrupt watchdog (rom cpu0=12 RTC_SW_CPU, cpu1=12 RTC_SW_CPU)
[RESET]    previous run: up 0d 04:18:10, last seen 2026-11-03 02:18:15 CST, heap 171248 (min 131516), wifi 3, ~274 KH/s
```

A reset reason of `RTC_SW_CPU` on both ROM codes with an IDF reason of "interrupt watchdog" or "panic" is normal: the panic handler itself performs the software reset after printing (b).

## Practice 2: keep a timestamped, reconnecting serial logger attached, and pin it to the right port

**What.** Run a small host-side logger that opens the board's serial port, timestamps every line, reconnects when the port disappears, and tags lines that mark a boot or crash (`rst:0x`, `Guru Meditation`, `Brownout`, `[RESET]`, "port lost", "port opened"). Pin it to the board's port by serial number or stable path, not to "whatever `/dev/cu.usbmodem*` exists".

**Why.** The panic text and backtrace exist only on the serial console for the one class of crash that leaves no core dump (Practice 5). (f) This project's logger ran for ten days, but the miner's USB link dropped on 2026-10-25 and on 2026-10-31 the logger reconnected to a different device that happened to enumerate as the next `usbmodem`: a Meshtastic node. It logged that node faithfully for two days while the miner crashed seven times unobserved. Also: on a board powered from USB, plugging the cable in is a power cycle (f); the first boot after a replug is yours, not the crash you were looking for.

**How.** One process owns the port. A second reader on the same port steals bytes from the first, so pause the logger while sending console commands and restart it immediately. Build a short delay into any destructive console command (Practice 7 uses three seconds) so the logger can be re-attached before the output you want appears. Keep the logs by date and `grep` them for the tagged lines; the hourly check in this project is one command.

## Practice 3: know where panic output goes on your board

**What.** Check `CONFIG_ESP_CONSOLE_*` in the sdkconfig your core was built with, and confirm once, with a deliberate crash, that panic text reaches the port you log.

**Why.** The panic handler writes through the ROM console path, not through `Serial`. On the prebuilt arduino-esp32 2.0.14 S3 config the console is UART0 with USB Serial/JTAG as a secondary output (`CONFIG_ESP_CONSOLE_UART_DEFAULT`, `CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG`) (b). So on a board whose only exposed port is the native USB connector, panics are visible, but only because of the secondary console setting; a board or config without it prints panics to UART pins nobody is watching. The same is true of a sketch built with `ARDUINO_USB_MODE=0` (USB-OTG, TinyUSB): the PHY is switched away from the USB Serial/JTAG peripheral and the secondary console has nowhere to go (e). (f) Confirmed on the T-Display S3 with `ARDUINO_USB_CDC_ON_BOOT`: three deliberate crashes and one real one all printed in full over USB, including the `ELF file SHA256:` line (Practice 4).

**How.** `CONFIG_ESP_SYSTEM_PANIC_PRINT_REBOOT` (b) means print then reboot. That is the right setting for an unattended appliance; `PRINT_HALT` would leave it dead until someone power-cycles it.

## Practice 4: archive the exact ELF of every build you flash

**What.** In the build's post-action, copy `firmware.elf` and `firmware.bin` to an archive folder named by firmware version plus the first sixteen hex digits of the ELF's SHA-256. Print that same SHA prefix from a `status` command.

**Why.** Backtraces and core dumps are addresses; the ELF turns them into function names, and only the ELF from the same link does. (f) Rebuilding the same sources did not reproduce the flashed image. From a scratch folder, 1.6 MB of 2.58 MB differed, because embedded source paths changed string lengths and shifted every address. From the original path, 300 KB still differed across 26 000 ranges, and symbolizing the wrong ELF produced plausible-looking nonsense: a Wi-Fi scan frame inside an HTTP fetch, a button driver inside the display task. Some of the difference is by design: `__DATE__`/`__TIME__` and the app descriptor's compile time (`CONFIG_APP_COMPILE_TIME_DATE`) change every build, so two builds never share a SHA unless those are pinned (e). The panic handler prints `ELF file SHA256: <16 hex>` and the core dump stores the same value (b), and `esp-coredump` refuses to decode against a mismatched ELF. The archive folder name makes the match a glance.

**How.** PlatformIO: `env.AddPostAction("$BUILD_DIR/firmware.bin", archive_elf)` in an `extra_scripts` file; see the reference implementation. The SHA that esptool embeds at `--elf-sha256-offset 0xb0` is the SHA-256 of the ELF file bytes (b), so `hashlib.sha256(elf_bytes)` matches it. Keep the archive out of version control. Note that each PlatformIO environment links its own ELF, so an `-ota` environment that extends the base one produces a different SHA from the base build; archive the one you actually uploaded.

## Practice 5: enable core dumps, and know which crashes leave one

**What.** Keep `CONFIG_ESP_COREDUMP_ENABLE_TO_FLASH` with a `coredump` partition (64 KB was enough for 17 tasks), add a boot-time line that says whether a dump is present, and a console command to erase it. Do not assume every reset writes one.

**Why.** (f) Measured on this device, build wb10:

| Crash | Console output | Reset reason recorded | Core dump written |
|---|---|---|---|
| CPU exception (store to address 0) | Guru Meditation, register dump, backtrace, ELF SHA | `PANIC (crash)` | yes, 27 780 bytes |
| Task watchdog (subscribed task stops feeding it) | `Task watchdog got triggered`, the task name, `abort()` backtrace, ELF SHA | `task watchdog` | yes, 29 444 bytes |
| Interrupt watchdog (core spins with interrupts off) | Guru Meditation for CPU1, both cores' backtraces, ELF SHA, printed twice | `interrupt watchdog` | **no** |

The interrupt-watchdog case fails in a specific way. Its panic text appeared twice, and the second backtrace was `xt_highint4 → panicHandler → esp_panic_handler → esp_core_dump_to_flash → esp_core_dump_write`: the watchdog fired again while the handler was erasing the coredump partition, aborting the write (f). Erasing 64 KB of flash takes on the order of the 300 ms interrupt-watchdog timeout (i). This is why seven real interrupt-watchdog resets on this device left the coredump partition holding a dump from ten days earlier. The reset reason and the serial console are the only record of that class of crash.

**How.** `esp_core_dump_image_get()` returns `ESP_OK` and a size when a dump is present and `ESP_ERR_INVALID_SIZE` when the partition is blank; `esp_core_dump_image_erase()` clears it (b). `ESP_OK` says a dump header with a plausible size is there, not that the image is intact, and a missing partition or a read error is a different answer from "blank", so print the error name rather than "none". Print the result at boot and erase before each deliberate test so "present" means "written by this crash". One stock-firmware quirk worth knowing: NerdMiner_v2 reads 0x3F0000, the coredump partition's offset in Espressif's `huge_app.csv`, looking for a web-flasher configuration marker at boot (b). A core dump there is harmless to it, but it is a reminder that two things may claim one flash region.

## Practice 6: read and decode a dump with matching tools

**What.** Read the partition with esptool, decode with `esp-coredump` against the archived ELF, and symbolize console backtraces with `addr2line` from the same toolchain.

**Why.** (f) Two host-side traps cost time here. First, PlatformIO's bundled esptool 4.5.1 only offers `--after hard_reset`, which on this S3 over native USB left the board in download mode after a flash read; esptool 5.x adds `--after watchdog-reset`, which brought it back every time. Install it in a separate venv rather than into PlatformIO's. Second, `esp-coredump` compares the ELF SHA stored in the dump with the ELF you pass and stops on a mismatch; that check is what proved the stale dump was from a build ten days old, and bypassing it (a one-line patch to `loader.py`) produced the nonsense symbolization described in Practice 4. Treat a SHA mismatch as the answer, not an obstacle. A dump is the task stacks and heap of the moment, so Wi-Fi passwords, pool credentials and tokens are in it; keep dumps with the ELF archive, not in an issue attachment, and read one before sharing it (i).

**How.**

```sh
# pause the serial logger first; this resets the board twice
esptool --chip esp32s3 --port /dev/cu.usbmodemXXXX --baud 921600 --after watchdog-reset \
        read-flash 0x3F0000 0x10000 dump.bin   # the huge_app layout; use the offset and size the boot line printed
python3 -m esp_coredump --chip esp32s3 info_corefile --core dump.bin --core-format raw \
        --gdb ~/.platformio/packages/tool-xtensa-esp-elf-gdb/bin/xtensa-esp32s3-elf-gdb \
        artifacts/<env>/<version>_<sha16>/firmware.elf
# a console backtrace line: Backtrace: 0x4037e2ae:0x3fc9e050 0x403841e5:0x3fc9e070 ...
xtensa-esp32s3-elf-addr2line -pfiaC -e firmware.elf 0x4037e2ae 0x403841e5 ...
```

The decoded dump lists every task with priority, core affinity and stack high-water mark, which doubles as a stack-size audit (f): the 17-task table from the task-watchdog test showed the largest consumer at 1.3 KB of a 15 KB stack.

## Practice 7: prove the capture chain on purpose, before you need it

**What.** Give the firmware a guarded console command that crashes it in each of the three ways, and run all three after any change to the console, logger, partition table, watchdog settings or core. Record the results in a table like the one in Practice 5.

**Why.** Nothing external can trigger an interrupt watchdog; only firmware that spins with interrupts off can (b). Without a deliberate crash, "we have core dumps enabled" is a belief. (f) Here the first run of the test settled, in ninety seconds, a question that a morning of flash reads had only inferred: interrupt-watchdog crashes leave no dump on this build.

**How.** Three variants, each requiring a `confirm` word and announcing itself three seconds before acting so the logger can be re-attached (Practice 2):

- `crashtest iwdt [core] confirm`: a task pinned to the chosen core at top priority runs `portDISABLE_INTERRUPTS(); for(;;){}`. `portDISABLE_INTERRUPTS` masks up to the excm level, and the interrupt watchdog runs at level 4, so it still fires (b). This is the same method ESP-IDF's own panic test app uses.
- `crashtest panic confirm`: store through a volatile null pointer. StoreProhibited, exception path, full dump.
- `crashtest twdt confirm`: call `esp_task_wdt_init(10, true)` to shorten the timeout, then start a task that subscribes with `esp_task_wdt_add(NULL)` and sleeps. In IDF 4.4 a second `esp_task_wdt_init` reconfigures the existing watchdog (b), so this works without a rebuild even when the production timeout is long (900 s in NerdMiner). On ESP-IDF 5.x the call takes an `esp_task_wdt_config_t` and a second init returns `ESP_ERR_INVALID_STATE`; `esp_task_wdt_reconfigure()` is the equivalent there (e).

Pass criteria for each run: the expected first line on the console, a backtrace for each core involved, the `ELF file SHA256` line matching the archive folder, the matching reset reason in the ring at the next boot, and the coredump line saying present or none as the table predicts.

## Practice 8: know the watchdog configuration you inherited

**What.** Read the prebuilt sdkconfig once and write down the watchdog facts for your core.

**Why.** They explain what you will and will not see. On arduino-esp32 2.0.14 for the S3 (b): interrupt watchdog 300 ms, checking both CPUs; task watchdog 5 s default, panic on trigger, watching only the core-0 idle task; the Arduino `loopTask` is not subscribed unless the sketch calls `enableLoopWDT()`. NerdMiner calls `disableCore0WDT()` because its hashers starve the idle task by design, and re-initializes the task watchdog to 900 s for the hasher tasks (b). So a stuck `loop()` or display task on this firmware produces no watchdog at all; only a stuck hasher or a locked-up core does. Decide which tasks deserve a heartbeat and subscribe them deliberately rather than relying on defaults.

## Practice 9: when you move tasks between cores, re-check every shared hardware lock

**What.** After changing task affinities or priorities, time every operation that takes a hardware peripheral lock from the other core: TLS handshakes, OTA image verification, flash writes, anything using the SHA, AES or DMA engines.

**Why.** On the S3, mbedTLS hardware acceleration, OTA image verification (`esp_image_verify` hashes the whole image) and anything else that hashes all take one lock, `esp_crypto_sha_aes_lock_acquire`, that covers SHA, AES and the crypto DMA (b). A FreeRTOS mutex has no cross-core fairness: when the holder releases it and immediately re-acquires, a waiter on the other core rarely wins, because the holder keeps running while the waiter is still being scheduled (b). The NerdMiner hardware hasher holds that lock for the whole of each 16 384-nonce job and takes it again at once. (f) While hasher and OTA shared a core (builds wb6 to wb8), the OTA image check after upload took 4 to 6 seconds. After the hasher was pinned to core 1 and everything else to core 0 (wb9, wb10), the same check took 182 and 156 seconds, long enough for the upload tool to give up and report failure while the board later rebooted into the new image anyway. The HTTPS fetches on core 0 were slowed the same way.

**How.** The fix that kept hashing unrestricted (wb11): an atomic "crypto wanted" counter that TLS fetches and the OTA callbacks hold while they run, and a check in the hasher every 512 nonces that, when the counter is non-zero, releases the engine, waits 200 µs with `esp_rom_delay_us`, and re-acquires it. The gap lets the core-0 waiter take the lock; the cost is about 6 percent of hash rate only while a fetch or upload is in progress. (f) The image check dropped back to 3 seconds and the upload tool reported OK. Print `xPortGetCoreID()` from each task's first line so the boot log shows the layout you think you built.

## Practice 10: keep a remote health signal for when serial is gone

**What.** Pick one external observation that proves the application is doing its job, and check it on a schedule.

**Why.** (f) For nine days the only evidence the miner was alive was the pool's view of it: a worker with a `lastshare` timestamp under two minutes old and a 5-minute hash rate. Ping proved the network stack was up, not that the firmware was working. The 5-minute figure swung between 215 and 384 KH/s on an unchanged build, so the 1-day average was the only number fit for before-and-after comparisons.

**How.** Query the pool or service API, not the device, and log the sample time. Pair it with ping latency: averages of 500 to 700 ms with 1 s spikes on this device matched the Wi-Fi modem-sleep symptom described in the [WiFi errata](../../wifi/reports/ESP32%20WiFi%20errata.md#4-power-save-dtim-and-u-apsd) (f). Note that mDNS can work for one tool and fail for another on the same host at the same moment: `ping nerdminer.local` resolved from the system cache while `espota.py` got no answer; uploading by IP address succeeded (f). Keep the IP handy.

## Practice 11: never write a time-series record with a clock you have not trusted yet

**What.** A log that will be read later against wall-clock time (a battery curve, a reset ring, a sensor history) must not take a sample until the clock has been set from NTP or a battery-backed RTC. Either wait, or record provisional entries against a monotonic counter and back-stamp them once the clock arrives.

**Why.** At boot the ESP32 system clock starts at the epoch unless something set it. An entry written in that window carries a 1970 date, sorts to the front of every ring and dump, and is indistinguishable from a real sample once the file is on a laptop. (f) The battery history in this project waits for NTP; the cost is at most the few minutes between power-on and the first fix, and only after a power loss. The S3 keeps its system time in the RTC domain across software, watchdog and panic resets (b), so after a crash the clock is still valid and the first entry after the reboot is correctly stamped. A board without an external RTC (this one has none; see Practice 8 on the hardware you have) loses the clock only when power is removed.

**How.** Two designs, pick by what the log is for:

- **Wait for the clock.** Simplest and what this project does. Gate the sampler on a sync flag that the NTP code sets, and on `time(NULL)` being past a build-time floor (say 1.6 billion seconds), since a flag alone does not survive a reboot of the NTP module's state. The first entry after power-on is a few minutes late; nothing is ever wrong.
- **Back-stamp from boot.** When the pre-NTP window matters (a device that logs the power-up itself, a boot that may never reach the network), record each early entry with the boot counter and the monotonic uptime from `esp_timer_get_time()`, and mark it provisional. When the first fix arrives, every provisional entry of this boot becomes `fix_epoch - (fix_uptime - entry_uptime) / 1000000` (uptimes in microseconds, epochs in seconds) and is rewritten in place. Entries from an earlier boot that never got a fix stay provisional and are shown as "boot N + uptime" in the dump, never as a date. On SPIFFS the rewrite is a seek and an 8-byte write per entry, the same call as the original sample; the filesystem is log-structured, so each one copies the 256-byte data page and rewrites the file's index page (e), a page pair per rewritten entry rather than 8 bytes. (i)

The reset ring in Practice 1 is the back-stamp design in miniature: the heartbeat stores the last known epoch in RTC memory, so the entry written at the next boot carries the time the previous run was last seen, not the time the new boot happened to have.

## Practice 12: let a bad OTA image revert itself

**What.** Keep every new OTA image unconfirmed until the firmware has passed a self-test of its own choosing, so a build that crashes before it works is rolled back by the bootloader instead of looping.

**Why.** The prebuilt sdkconfig for the S3 already sets `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE` (`CONFIG_APP_ROLLBACK_ENABLE` is its legacy alias from `sdkconfig.rename`) (b), so the machinery exists, with one proviso: the state machine lives in the second-stage bootloader, which OTA never rewrites, so a board first flashed with a bootloader built without the option never marks an image pending; after the first OTA, check once that `esp_ota_get_state_partition()` reports `ESP_OTA_IMG_PENDING_VERIFY` (i). Then: a freshly written OTA slot boots once in a pending state, and if the device resets before the application marks the image valid, the bootloader marks it aborted and boots the previous slot (e). What takes the protection away is the core. `initArduino()` runs before `setup()`, and unless the sketch defines `verifyRollbackLater()` to return true it marks the pending image valid at once (b, `esp32-hal-misc.c`), so a build that crashes in `setup()` is already confirmed, and the reset ring of Practice 1 is all the record you get. (i) This is not exercised on the firmware in these notes; it is what the core and the IDF documentation say, and the hook is three lines.

**How.** Define `bool verifyRollbackLater() { return true; }` in the sketch, and call `esp_ota_mark_app_valid_cancel_rollback()` from a self-test the firmware can pass on its own: every task started, the display drawn, a known-answer block through the hardware hasher. The first share accepted by the pool is the stronger test, since it exercises Wi-Fi, TLS, the hasher and the display together, but it also depends on the WAN, DNS and a remote server, and a device that sleeps on battery or boots during an outage would then revert a healthy build; use it only where that trade is wanted. Give the test a deadline: a pending image stays pending for as long as the firmware runs, so a build that hangs without tripping a watchdog, or waits for a service that happens to be down, is neither confirmed nor reverted until something resets the chip. After the deadline, `esp_ota_mark_app_invalid_rollback_and_reboot()` makes the decision instead of chance (i). The confirming call is harmless when nothing is pending, so it can run on every boot. Rollback also needs somewhere to go: the other slot must hold a bootable image, so bench the whole cycle once (flash, update, fail the self-test, watch it revert) before relying on it. Mind the one-reset rule: any reset while pending reverts, including a power cycle or a deliberate `esp_restart()`, so the self-test must be reachable within the first boot and not after a reboot the firmware schedules for itself. `esp_ota_mark_app_invalid_rollback_and_reboot()` is the explicit form for a self-test that fails outright (e).

## Practice 13: the S3 debugs itself over the USB port it already has

**What.** On a board whose USB connector is wired to the chip's own USB pins, a debugger needs no probe: OpenOCD talks to the USB Serial/JTAG controller over the same cable as the console.

**Why.** The USB Serial/JTAG controller on GPIO19 and GPIO20 is a fixed-function device that offers a CDC serial channel and a JTAG channel at once, and the IDF documentation says JTAG debugging works "simultaneous with serial operations" (e). The cable that carries the logger of Practice 2 therefore also carries breakpoints, single-stepping, two hardware watchpoints and a backtrace of every task, which is the quickest way to see what a stuck core is doing while it is stuck. Two limits shape its use on this build. The prebuilt 2.0.14 libraries panic with `CONFIG_ESP_SYSTEM_PANIC_PRINT_REBOOT` but also with `CONFIG_ESP32S3_DEBUG_OCDAWARE=y` (b), so the panic handler checks for an attached debugger first and, finding one, halts and hands it control instead of printing and rebooting (e). A debugger attached before the fault therefore gets the post-mortem; one attached after a reboot gets nothing, and the GDB-stub panic handler for the no-debugger case means rebuilding the IDF libraries. And the S3 has two hardware watchpoints, the last of which the 2.0.14 sdkconfig already spends on `CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK` (b); one GDB watchpoint still works, and the IDF tips page says a second one "will not provide expected results" (e). OpenOCD's S3 target disables the timer-group and RTC watchdogs when it halts the chip (p, `esp32s3_disable_wdts()`), so halting under the debugger does not trip the watchdogs of Practice 8; the Wi-Fi link drops while halted, which is the price. (i) Not exercised on this firmware.

**How.** PlatformIO: `debug_tool = esp-builtin` in the environment, which the generic `esp32-s3-devkitc-1` board definition defaults to and the LilyGo definitions do not (p, `platform-espressif32` `boards/*.json`), plus `debug_init_break = tbreak setup` to stop somewhere known. Plain OpenOCD: `openocd -f board/esp32s3-builtin.cfg` (e). The device vanishes in deep sleep and when the sketch reconfigures GPIO19 or GPIO20 (e), so the battery guide's sleep sequence ends a session, and a sketch that breaks the USB setup is recovered by holding GPIO0 low through a reset to reach download mode. With `ARDUINO_USB_MODE=0` the OTG peripheral owns the PHY and the JTAG channel is gone with the secondary console of Practice 3 (i).

## Reference implementation (trimmed)

Console commands, Arduino, arduino-esp32 2.0.14:

```cpp
#include <esp_task_wdt.h>
#include <esp_core_dump.h>
#include <esp_ota_ops.h>
#include <strings.h>

static bool ieq(const char* a, const char* b) { return strcasecmp(a, b) == 0; }

static void cmdCoredump(int argc, char** argv) {
    if (argc >= 2 && ieq(argv[1], "erase")) {
        if (!(argc >= 3 && ieq(argv[2], "confirm"))) { Serial.println("usage: coredump erase confirm"); return; }
        Serial.printf("coredump partition erased (%s)\n", esp_err_to_name(esp_core_dump_image_erase()));
        return;
    }
    size_t addr = 0, size = 0;
    esp_err_t err = esp_core_dump_image_get(&addr, &size);
    if (err == ESP_OK) Serial.printf("coredump: present, %u bytes at 0x%06x\n", size, addr);
    else Serial.printf("coredump: %s\n", esp_err_to_name(err));   // INVALID_SIZE is a blank partition; anything else is a broken capture path
}

static void crashSpinNoInterrupts(void*) { portDISABLE_INTERRUPTS(); for (;;) {} }
static void crashStarveTaskWdt(void*)    { esp_task_wdt_add(NULL); for (;;) vTaskDelay(1000 / portTICK_PERIOD_MS); }

static void cmdCrashTest(int argc, char** argv) {
    const char* kind = argc >= 2 ? argv[1] : "";
    bool iwdt = ieq(kind, "iwdt"), panic = ieq(kind, "panic"), twdt = ieq(kind, "twdt");
    if (argc < 3 || !(iwdt || panic || twdt) || !ieq(argv[argc - 1], "confirm")) { /* print usage */ return; }
    int core = (iwdt && argc >= 4) ? (atoi(argv[2]) != 0) : 1;
    Serial.println("crashing in 3 s…"); Serial.flush(); delay(3000);   // time to re-attach the logger
    if (iwdt)      xTaskCreatePinnedToCore(crashSpinNoInterrupts, "crashtest", 2048, NULL, configMAX_PRIORITIES - 1, NULL, core);
    else if (twdt) { esp_task_wdt_init(10, true); xTaskCreate(crashStarveTaskWdt, "crashtest", 2048, NULL, 1, NULL); }
    else           { volatile uint32_t zero = 0; *(volatile uint32_t*)zero = 0xDEADBEEF; }
}

// in `status`: the value the panic handler prints as "ELF file SHA256:"
char sha[65] = {0}; esp_ota_get_app_elf_sha256(sha, sizeof(sha));
Serial.printf("firmware %s  built %s %s  elf sha %.16s\n", CURRENT_VERSION, __DATE__, __TIME__, sha);

// at boot, next to the reset-log line
size_t a = 0, s = 0;
esp_err_t e = esp_core_dump_image_get(&a, &s);
if (e == ESP_OK) Serial.printf("coredump: present, %u bytes\n", s); else Serial.printf("coredump: %s\n", esp_err_to_name(e));

// OTA rollback (Practice 12): keep a new image pending until the self-test passes
bool verifyRollbackLater() { return true; }                   // overrides the core's weak default, which confirms before setup()
// where the self-test passes (once per boot; the call reads otadata from flash every time, so guard it):
//   static bool confirmed = false;
//   if (!confirmed) { confirmed = true; esp_ota_mark_app_valid_cancel_rollback(); }   // no-op when nothing is pending
```

PlatformIO post-build ELF archive (`extra_scripts = post:post_build.py`):

```python
import hashlib, re, shutil
from pathlib import Path
Import("env")

def archive_elf(source, target, env):
    project = Path(env.subst("$PROJECT_DIR")); build = Path(env.subst("$BUILD_DIR")); name = env.subst("$PIOENV")
    elf = build / "firmware.elf"
    if not elf.exists(): return
    sha = hashlib.sha256(elf.read_bytes()).hexdigest()[:16]          # == esp_app_desc.app_elf_sha256 prefix
    m = re.search(r'CURRENT_VERSION\s+"([^"]+)"', (project / "src" / "version.h").read_text())
    out = project / "artifacts" / name / f"{m.group(1) if m else 'unknown'}_{sha}"
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(elf, out / "firmware.elf"); shutil.copy2(build / "firmware.bin", out / "firmware.bin")
    print(f"ELF archived: artifacts/{name}/{out.name}/ (a panic will print 'ELF file SHA256: {sha}')")

env.AddPostAction("$BUILD_DIR/firmware.bin", archive_elf)
```

Cooperative release of the shared crypto lock in a long-running hardware-SHA loop (Practice 9):

```cpp
extern std::atomic<int> g_cryptoWanted;                       // ++ around TLS fetches and OTA, -- after
struct CryptoWant { CryptoWant() { g_cryptoWanted++; } ~CryptoWant() { g_cryptoWanted--; } };

esp_sha_acquire_hardware();
for (uint32_t n = start; n < end; ++n) {
    if ((n & 0x1FF) == 0 && n != start && g_cryptoWanted.load(std::memory_order_relaxed) > 0) {
        esp_sha_release_hardware(); esp_rom_delay_us(200); esp_sha_acquire_hardware();
        REG_WRITE(SHA_MODE_REG, SHA2_256);                    // re-arm after release: the release gates the engine's clock (b),
                                                              // and the other core may have used the engine, so nothing in H/M survives
    }
    /* hash one nonce: load the midstate into SHA_H_MEM and the block into SHA_M_MEM, start, read the digest.
       The reload is per nonce on purpose; a loop that preloads them once would hash garbage after the first yield */
}
esp_sha_release_hardware();
```

## Pre-flight checklist

- Reset-reason ring with a previous-run snapshot in RTC memory; newest entry printed at boot; whole ring on the console.
- Serial logger: timestamped, reconnecting, pinned to this board's port, tagging boot and crash lines; nobody else opens the port while it runs.
- Panic console confirmed to reach the logged port with a deliberate crash.
- Every flashed build's ELF archived under `<version>_<sha16>`; `status` prints the same SHA.
- Coredump partition present; boot line says present or none; `coredump erase confirm` available.
- `crashtest` run for all three variants after any change to console, logger, partitions, watchdogs or core; results table updated. Expect no dump from the interrupt watchdog on this build (Practice 5); a different console, partition layout or IDF gets its own answer from the test.
- esptool 5.x available for `--after watchdog-reset`; `esp-coredump` and the toolchain's gdb and addr2line located.
- Watchdog facts written down: which tasks are subscribed, which idle tasks are watched, what `enableLoopWDT` and `disableCore0WDT` do in your sketch.
- After any core-affinity or priority change: OTA finalize time and TLS fetch time measured before and after; task start lines print their core.
- One remote health signal (service-side) checked on a schedule; comparisons use a long enough average.
- Time-series logs either wait for NTP or back-stamp provisional entries; no 1970 dates can reach a dump.
- New OTA images stay pending until the self-test passes (`verifyRollbackLater()` returns true; `esp_ota_mark_app_valid_cancel_rollback()` after the first accepted share); any reset before that reverts to the previous slot.
- Built-in JTAG tried once while nothing is wrong: `debug_tool = esp-builtin`, a breakpoint in `setup()` hit, the task list read.

## Common mistakes to avoid

- Rebuilding "the same" firmware to get an ELF for symbolization. It will not match; archive at build time.
- Assuming every reset writes a core dump. Interrupt-watchdog resets did not, and the stale dump in the partition will decode confidently against the wrong story unless you check its ELF SHA.
- Bypassing the `esp-coredump` SHA check. The mismatch is the finding.
- A logger that opens "the" `usbmodem` port. It will log whatever enumerates next.
- Sending console commands while the logger holds the port; both lose bytes.
- Reading the 5-minute figure from a noisy external source as a before-and-after measurement.
- Using `--after hard_reset` on an S3 over native USB on macOS; it can stay in download mode.
- Treating a timed-out OTA upload as failed without checking the board: here the image was complete and the board rebooted into it minutes later.
- Pinning a task that holds a hardware lock to its own core without checking who else needs that lock.
- Logging timestamped records before the clock is set. They look like real samples from 1970 and sort first in every dump.
- Leaving the core's default rollback behaviour, which confirms a new OTA image before `setup()` runs; a crash loop after a bad upload then never reverts.
- Attaching a debugger after the reboot and expecting the crash: the panic handler hands control to a debugger that is already attached, and reboots otherwise.

## Sources

Links as of 2026-11-03; not re-fetched for this document.

- ESP-IDF 4.4 Programming Guide, ESP32-S3: Fatal Errors (panic handler, `ELF file SHA256`), Core Dump, Watchdogs (interrupt and task), `esp_reset_reason`: https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/
- `esp-coredump` host tool: https://github.com/espressif/esp-coredump
- esptool `read-flash` and `--after` options: https://docs.espressif.com/projects/esptool/en/latest/esp32s3/
- arduino-esp32 2.0.14, `cores/esp32/esp32-hal-misc.c` (`disableCore0WDT`, `enableLoopWDT`, `verifyRollbackLater` and the rollback block in `initArduino`) and `tools/sdk/esp32s3/qio_opi/include/sdkconfig.h` (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`, `CONFIG_APP_ROLLBACK_ENABLE`): https://github.com/espressif/arduino-esp32/tree/2.0.14
- ESP-IDF 4.4 Programming Guide, ESP32-S3: Over The Air Updates, "App rollback" (image states, `esp_ota_mark_app_valid_cancel_rollback`, `esp_ota_mark_app_invalid_rollback_and_reboot`): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/api-reference/system/ota.html
- ESP-IDF 4.4 Programming Guide, ESP32-S3: JTAG Debugging (`board/esp32s3-builtin.cfg`), its "Tips and Quirks" (two hardware breakpoints, two watchpoints, the `CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK` conflict) and the USB Serial/JTAG Controller Console page (GPIO19/20, serial and JTAG together, lost in sleep): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/api-guides/jtag-debugging/index.html
- openocd-esp32 `src/target/espressif/esp32s3.c` at `394930a` (`esp32s3_disable_wdts()` on halt): https://github.com/espressif/openocd-esp32/blob/394930a6a61cadd7c04ad2cea8f951356d31eeef/src/target/espressif/esp32s3.c; platformio/platform-espressif32 `boards/esp32-s3-devkitc-1.json` at `f6ec392` (`"default_tool": "esp-builtin"`; the pioarduino fork's copy at `f767496` says the same): https://github.com/platformio/platform-espressif32/blob/f6ec3926f9f660ee9abada8540ffe1e205da4bbf/boards/esp32-s3-devkitc-1.json; ESP-IDF 4.4 Fatal Errors page (`CONFIG_ESP32S3_DEBUG_OCDAWARE`): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/api-guides/fatal-errors.html
- ESP-IDF `components/esp_hw_support/port/esp32s3/esp_crypto_lock.c` (one lock for SHA, AES and crypto DMA) and `components/mbedtls/port/sha/dma/sha.c` (`esp_sha_acquire_hardware`)
- NerdMiner_v2 upstream: https://github.com/BitMaker-hub/NerdMiner_v2. The fork these notes come from (`src/resetlog.cpp`, `src/SerialConfig.cpp`, `src/ota.cpp`, `src/battlog.cpp`, `post_build_merge.py`, `tools/serial_log.py`) lives in a private repository; the reference implementation above is the reachable form of it.
