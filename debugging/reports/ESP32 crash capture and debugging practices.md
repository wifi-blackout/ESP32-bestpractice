# ESP32 crash capture and debugging practices

Field notes from one ESP32-S3 appliance, a NerdMiner_v2 fork on a LilyGo T-Display S3 AMOLED, written up in the form of the other guides in this repository. The device mines around the clock, is reachable over Wi-Fi and USB, and rebooted on its own seven times in three days without leaving a usable record. Getting from "it reboots" to a captured, symbolized, reproducible crash took the steps below. Each practice says what to do, why, and how, and tags its evidence.

## How to read this guide

| Tag | Meaning |
|---|---|
| (b) | Verified by reading pinned core or SDK source: arduino-esp32 2.0.14 (framework-arduinoespressif32 3.20014.231204) on ESP-IDF 4.4.6, prebuilt `esp32s3/qio_opi` sdkconfig |
| (e) | Espressif documentation or tool behaviour |
| (f) | Measured in the field on the NerdMiner fork (`wifi-blackout/NerdMiner_v2`, branch `serial-config`, builds wb6 to wb11, 2026-10-24 to 2026-11-03) |
| (i) | Inference or recommendation from this write-up |

Versions matter here. arduino-esp32 3.x moved to ESP-IDF 5.x, where the panic handler, core-dump format and `esp_task_wdt` API changed. The mechanisms below exist on both, but check line references and API names against your core before relying on them.

Host tools used: PlatformIO 6 with `tool-esptoolpy` 4.5.1, esptool 5.6.0 in a separate venv, `esp-coredump` 1.15.0, `xtensa-esp32s3-elf-gdb` and `-addr2line` from the PlatformIO toolchain packages, macOS 15.

## Practice 1: record why the chip reset and what the previous run looked like

**What.** At every boot, read `esp_reset_reason()` and the ROM reset codes for both CPUs, pair them with a snapshot of the previous run, and append the pair to a small ring in NVS. Keep the snapshot in `RTC_NOINIT_ATTR` memory, refreshed about once a second from a task that already runs periodically: uptime, wall-clock time, free and minimum heap, Wi-Fi status, and one application health number (here the hash rate).

**Why.** RTC slow memory survives software, watchdog and panic resets but not power loss, so a missing snapshot itself tells you the board lost power (b). The ring turns "it rebooted sometime last night" into a dated list with the cause. (f) On this device the ring showed seven interrupt-watchdog resets between 2026-11-01 and 2026-11-03, after runs of 1.5 to 21 hours, every one with Wi-Fi connected, 170 KB free heap and normal hash rate. That ruled out leaks, Wi-Fi and the pool before any other tool was involved. It also showed which reboots were deliberate: an OTA shows as "software restart", a USB replug as "power-on" with no snapshot.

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

**Why.** The panic handler writes through the ROM console path, not through `Serial`. On the prebuilt arduino-esp32 2.0.14 S3 config the console is UART0 with USB Serial/JTAG as a secondary output (`CONFIG_ESP_CONSOLE_UART_DEFAULT`, `CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG`) (b). So on a board whose only exposed port is the native USB connector, panics are visible, but only because of the secondary console setting; a board or config without it prints panics to UART pins nobody is watching. (f) Confirmed on the T-Display S3 with `ARDUINO_USB_CDC_ON_BOOT`: three deliberate crashes and one real one all printed in full over USB, including the `ELF file SHA256:` line (Practice 4).

**How.** `CONFIG_ESP_SYSTEM_PANIC_PRINT_REBOOT` (b) means print then reboot. That is the right setting for an unattended appliance; `PRINT_HALT` would leave it dead until someone power-cycles it.

## Practice 4: archive the exact ELF of every build you flash

**What.** In the build's post-action, copy `firmware.elf` and `firmware.bin` to an archive folder named by firmware version plus the first sixteen hex digits of the ELF's SHA-256. Print that same SHA prefix from a `status` command.

**Why.** Backtraces and core dumps are addresses; the ELF turns them into function names, and only the ELF from the same link does. (f) Rebuilding the same sources did not reproduce the flashed image. From a scratch folder, 1.6 MB of 2.58 MB differed, because embedded source paths changed string lengths and shifted every address. From the original path, 300 KB still differed across 26 000 ranges, and symbolizing the wrong ELF produced plausible-looking nonsense: a Wi-Fi scan frame inside an HTTP fetch, a button driver inside the display task. The panic handler prints `ELF file SHA256: <16 hex>` and the core dump stores the same value (b), and `esp-coredump` refuses to decode against a mismatched ELF. The archive folder name makes the match a glance.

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

**How.** `esp_core_dump_image_get()` returns `ESP_OK` and a size when a dump is present and `ESP_ERR_INVALID_SIZE` when the partition is blank; `esp_core_dump_image_erase()` clears it (b). Print the result at boot and erase before each deliberate test so "present" means "written by this crash". One stock-firmware quirk worth knowing: NerdMiner_v2 reads 0x3F0000, the coredump partition's offset in Espressif's `huge_app.csv`, looking for a web-flasher configuration marker at boot (b). A core dump there is harmless to it, but it is a reminder that two things may claim one flash region.

## Practice 6: read and decode a dump with matching tools

**What.** Read the partition with esptool, decode with `esp-coredump` against the archived ELF, and symbolize console backtraces with `addr2line` from the same toolchain.

**Why.** (f) Two host-side traps cost time here. First, PlatformIO's bundled esptool 4.5.1 only offers `--after hard_reset`, which on this S3 over native USB left the board in download mode after a flash read; esptool 5.x adds `--after watchdog-reset`, which brought it back every time. Install it in a separate venv rather than into PlatformIO's. Second, `esp-coredump` compares the ELF SHA stored in the dump with the ELF you pass and stops on a mismatch; that check is what proved the stale dump was from a build ten days old, and bypassing it (a one-line patch to `loader.py`) produced the nonsense symbolization described in Practice 4. Treat a SHA mismatch as the answer, not an obstacle.

**How.**

```sh
# pause the serial logger first; this resets the board twice
esptool --chip esp32s3 --port /dev/cu.usbmodemXXXX --baud 921600 --after watchdog-reset \
        read-flash 0x3F0000 0x10000 dump.bin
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
- `crashtest twdt confirm`: call `esp_task_wdt_init(10, true)` to shorten the timeout, then start a task that subscribes with `esp_task_wdt_add(NULL)` and sleeps. In IDF 4.4 a second `esp_task_wdt_init` reconfigures the existing watchdog (b), so this works without a rebuild even when the production timeout is long (900 s in NerdMiner).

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
- **Back-stamp from boot.** When the pre-NTP window matters (a device that logs the power-up itself, a boot that may never reach the network), record each early entry with the boot counter and the monotonic uptime from `esp_timer_get_time()`, and mark it provisional. When the first fix arrives, every provisional entry of this boot becomes `fix_epoch - (fix_uptime - entry_uptime)` and is rewritten in place. Entries from an earlier boot that never got a fix stay provisional and are shown as "boot N + uptime" in the dump, never as a date. On SPIFFS the rewrite is a seek and an 8-byte write per entry, the same cost as the original sample. (i)

The reset ring in Practice 1 is the back-stamp design in miniature: the heartbeat stores the last known epoch in RTC memory, so the entry written at the next boot carries the time the previous run was last seen, not the time the new boot happened to have.

## Reference implementation (trimmed)

Console commands, Arduino, arduino-esp32 2.0.14:

```cpp
#include <esp_task_wdt.h>
#include <esp_core_dump.h>
#include <esp_ota_ops.h>

static void cmdCoredump(int argc, char** argv) {
    if (argc >= 2 && ieq(argv[1], "erase")) {
        if (!(argc >= 3 && ieq(argv[2], "confirm"))) { Serial.println("usage: coredump erase confirm"); return; }
        Serial.printf("coredump partition erased (%s)\n", esp_err_to_name(esp_core_dump_image_erase()));
        return;
    }
    size_t addr = 0, size = 0;
    if (esp_core_dump_image_get(&addr, &size) == ESP_OK) Serial.printf("coredump: present, %u bytes at 0x%06x\n", size, addr);
    else Serial.println("coredump: none");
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
if (esp_core_dump_image_get(&a, &s) == ESP_OK) Serial.printf("coredump: present, %u bytes\n", s); else Serial.println("coredump: none");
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
        REG_WRITE(SHA_MODE_REG, SHA2_256);                    // re-arm after release
    }
    /* hash one nonce */
}
esp_sha_release_hardware();
```

## Pre-flight checklist

- Reset-reason ring with a previous-run snapshot in RTC memory; newest entry printed at boot; whole ring on the console.
- Serial logger: timestamped, reconnecting, pinned to this board's port, tagging boot and crash lines; nobody else opens the port while it runs.
- Panic console confirmed to reach the logged port with a deliberate crash.
- Every flashed build's ELF archived under `<version>_<sha16>`; `status` prints the same SHA.
- Coredump partition present; boot line says present or none; `coredump erase confirm` available.
- `crashtest` run for all three variants after any change to console, logger, partitions, watchdogs or core; results table updated. Expect no dump from the interrupt watchdog.
- esptool 5.x available for `--after watchdog-reset`; `esp-coredump` and the toolchain's gdb and addr2line located.
- Watchdog facts written down: which tasks are subscribed, which idle tasks are watched, what `enableLoopWDT` and `disableCore0WDT` do in your sketch.
- After any core-affinity or priority change: OTA finalize time and TLS fetch time measured before and after; task start lines print their core.
- One remote health signal (service-side) checked on a schedule; comparisons use a long enough average.
- Time-series logs either wait for NTP or back-stamp provisional entries; no 1970 dates can reach a dump.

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

## Sources

Links as of 2026-11-03; not re-fetched for this document.

- ESP-IDF 4.4 Programming Guide, ESP32-S3: Fatal Errors (panic handler, `ELF file SHA256`), Core Dump, Watchdogs (interrupt and task), `esp_reset_reason`: https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/
- `esp-coredump` host tool: https://github.com/espressif/esp-coredump
- esptool `read-flash` and `--after` options: https://docs.espressif.com/projects/esptool/en/latest/esp32s3/
- arduino-esp32 2.0.14, `cores/esp32/esp32-hal-misc.c` (`disableCore0WDT`, `enableLoopWDT`, rollback hooks) and `tools/sdk/esp32s3/qio_opi/include/sdkconfig.h`: https://github.com/espressif/arduino-esp32/tree/2.0.14
- ESP-IDF `components/esp_hw_support/port/esp32s3/esp_crypto_lock.c` (one lock for SHA, AES and crypto DMA) and `components/mbedtls/port/sha/dma/sha.c` (`esp_sha_acquire_hardware`)
- NerdMiner_v2 upstream: https://github.com/BitMaker-hub/NerdMiner_v2. The fork these notes come from (`src/resetlog.cpp`, `src/SerialConfig.cpp`, `src/ota.cpp`, `src/battlog.cpp`, `post_build_merge.py`, `tools/serial_log.py`) lives in a private repository; the reference implementation above is the reachable form of it.
