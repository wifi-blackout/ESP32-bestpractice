# ESP32 battery and power practices

Field notes from adding a single-cell LiPo to a mains-powered ESP32-S3 appliance, the NerdMiner_v2 fork on a LilyGo T-Display S3 AMOLED Touch that the [crash capture guide](../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) comes from. The board runs both cores flat out with the radio awake, so the cell is backup for outages, not a way to run unplugged for long. Everything here was needed to make that safe: knowing what the board's charger and sense circuit actually provide, reading the cell honestly, logging it across reboots, keeping USB serial from stalling the firmware once the cable is pulled, and shutting down before the cell is damaged. Each practice says what to do, why, and how, and tags its evidence.

## How to read this guide

| Tag | Meaning |
|---|---|
| (b) | Verified by reading pinned core or SDK source: arduino-esp32 2.0.14 (framework-arduinoespressif32 3.20014.231204) on ESP-IDF 4.4.6 |
| (h) | Hardware fact from the LilyGo schematic (`T-Display-S3-AMOLED-Touch.pdf`, V1.0, 2023-11-20) or the LilyGo-AMOLED-Series library at commit `e17360c` (2026-10-21) |
| (e) | Espressif documentation or tool behaviour |
| (f) | Measured on the NerdMiner fork on 2026-11-03, builds wb13 to wb15, with a bench meter for the cell |
| (i) | Inference or recommendation from this write-up |

The numbers are from one board and one cell. The practices transfer; the thresholds and currents do not.

## Practice 1: find out what the board's power circuit gives firmware, from the schematic

**What.** Before writing a line of battery code, read the board's schematic for four things: the charger and its programmed current, whether any charge or USB-present signal reaches a GPIO, how the cell voltage is sensed, and what the power path does when both USB and battery are present.

**Why.** Listings and forum posts disagree, and a library that "supports the battery" may support a different variant. (h) On this board: the charger is a TP4065 linear single-cell charger with a 2.2 kΩ program resistor. The datasheet's formula for currents above 0.2 A is R_PROG = 1050 / I_BAT, so 2.2 kΩ programs about 480 mA (its table gives 500 mA at 2.1 kΩ), which is 1C for a 500 mAh cell and above 0.5C for anything under 1000 mAh. The part is a five-pin SOT-23 with CHRG, GND, BAT, VCC and PROG, and that is the whole pin list: there is no thermistor input, so the only temperature it reacts to is its own die, folding the current back when the chip runs hot, which the datasheet says to expect above 0.4 A. A cell charging inside a closed enclosure next to the display and two busy cores is therefore unmonitored, and most cell datasheets stop charging above about 45 °C (i). Fit a cell the programmed current suits, or change the program resistor; charging with the load off only takes the board's heat away, the cell still receives the programmed current. Its CHRG pin drives a red LED only. The cell goes through a 100 k / 100 k divider to GPIO4, which is ADC1 channel 3. VBUS is not sensed anywhere, there is no fuel gauge and no real-time clock. USB and battery both feed one buck regulator, USB through a Schottky diode and the battery through a P-channel MOSFET that USB turns off, so plugging USB into a board that has a battery does not reset it, while a board without a battery power-cycles on every plug (f). The library's `isCharging()` and `isBatteryConnect()` return false for this variant because there is nothing to ask; the Plus variant has a BQ25896 charger on I2C and a PCF85063 RTC, and the library's battery functions exist for it. Retail pages said TP4065, forum posts said TP4056; the schematic settled it.

**How.** Write the findings down next to the pin map (see the [board inventory](../../board/reports/ESP32%20board%20inventory.md) note), and design against what is really there: here, voltage only, inferred everything else. Note the regulator type and its dropout while you are in the schematic: this board has a buck converter, but a board with a linear regulator of the AMS1117 class needs about a volt of headroom, so once the cell is below roughly 4 V the 3.3 V rail cannot hold through a Wi-Fi transmit burst and the brownout detector resets the chip (i). The reset ring (debugging guide, Practice 1) then fills with `ESP_RST_BROWNOUT` entries that no firmware change will fix.

## Practice 2: read the cell with ADC1 and calibrate once against a meter

**What.** Use an ADC1 pin, 11 dB attenuation, the core's calibrated millivolt read averaged over a handful of samples, multiply by the divider ratio, and store one multiplier in NVS set from a meter reading taken at the same moment.

**Why.** ADC2 is shared with the Wi-Fi driver: on the classic ESP32 under IDF 4.4 a read fails with `ESP_ERR_TIMEOUT` for as long as Wi-Fi is started, on the S3 it "may fail" (e), and the Arduino core turns that failure into a bad reading: 3.3.12 `analogReadMilliVolts()` returns 0, and 2.0.14 runs the zero count through the calibration curve and returns whatever that curve gives at zero, which is not a cell voltage either; both write an error-level log line, which the default `CORE_DEBUG_LEVEL=0` compiles out, and the raw `analogRead()` on 3.3.12 logs nothing at any level (s). A cell monitor on an ADC2 pin can therefore read 0 V at any moment while Wi-Fi is up, always on the classic ESP32 under IDF 4.4 and intermittently on the S3, and a naive low-battery guard acts on it; ADC1 is fine. The eFuse-calibrated `analogReadMilliVolts()` was within a percent on this board (f; the figure is one board at one attenuation over the top of the cell's range, not a specification) (it applies the factory line-fitting or curve-fitting constants; the raw count scaled by 3300/4095 is not, because the reference varies from 1000 to 1200 mV between chips (e)), the two divider resistors add up to another percent, and a single multiplier absorbs both (i). Keep the divided voltage inside the attenuation's measurable range, 150 to 2450 mV at 11 dB on the classic ESP32 and 0 to 3100 mV on the S3 (e); a 1:1 divider puts a full cell at 2.1 V. (f) Sixteen averaged reads were stable to ±1 mV and 0.5 percent low against the meter; the stored factor was 1.0051 from one pairing and 1.0044 from another five minutes later, a 3 mV difference, below the spread. The trap is timing: on the charger the cell floats and moves, the meter read 4.209, 4.187 and 4.176 V over ten minutes while the board's own reads tracked the same drift, so a calibration paired with a reading from two minutes earlier is off by more than the error it corrects.

**How.** `analogSetPinAttenuation(pin, ADC_11db)` once, then average sixteen `analogReadMilliVolts(pin)` and multiply by two for a 1:1 divider. Keep a `battery cal <volts>` console command that samples now and stores `meter / raw` in NVS; print the factor in `status`. Calibrate on battery with USB unplugged if you can, when the voltage moves slowly.

## Practice 3: log the cell on a fixed cadence into a ring that survives reboots

**What.** Sample on the clock's 5-minute boundaries, after NTP has set the clock, into a fixed-size ring file on SPIFFS; scan it at boot to continue after the newest entry; dump it over the console as CSV.

**Why.** A battery curve is only useful if it spans reboots, OTA updates and crashes, and if every point has a real time. (f) The ring here is 17 280 entries of 8 bytes, 60 days at 5 minutes, in 135 KB of an 896 KB SPIFFS partition; the sampler is a 4 KB-stack task at priority 2 on the core that already runs the display and the network stack. Entries hold the boundary epoch, millivolts and two flags (USB host reading, Wi-Fi up). Erased flash reads 0xFF, so a slot whose epoch is 0xFFFFFFFF is empty; the boot scan finds the newest epoch and resumes at the next slot. Waiting for NTP is the [debugging guide's Practice 11](../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md#practice-11-never-write-a-time-series-record-with-a-clock-you-have-not-trusted-yet): the cost was at most a few minutes after a power-on, and the first entry after each of today's reboots was correctly stamped because the S3 keeps system time across software and watchdog resets (b).

**How.** Create the file once at full length, filled with 0xFF, then open it with mode `"r+"`, seek to the slot and write 8 bytes. SPIFFS is log-structured: each 8-byte write copies the 256-byte data page and rewrites the file's index page (e), a few hundred bytes of flash traffic per sample rather than one in-place write, still negligible wear at a 5-minute cadence. Once the ring has wrapped no slot reads 0xFFFFFFFF; the newest-epoch scan is what finds the head. Guard file access with a mutex shared by the sampler and the console dump. For the dump, raise the console task's priority above the display and network tasks for the duration, then restore it: the dump of 17 280 lines is a second or two over USB and it should win while it runs, and only then. Stamp samples with the boundary itself, not the wake time, and skip a sample whose boundary equals the newest entry's, which happens when the clock steps.

## Practice 4: USB serial does not know the cable was pulled

**What.** On the ESP32-S3's built-in USB Serial/JTAG port, set a short transmit timeout at startup, and detect "a host is reading" by whether the transmit buffer drains, not by the core's connected flag.

**Why.** (b) In arduino-esp32 2.0.14 `HWCDC` starts with a transmit timeout of 0 so an unplugged board never blocks, sets it to 100 ms the first time a host drains the port, and only clears its connected flag on a USB bus reset, which pulling the cable does not produce. The transmit ring is 256 bytes. So a board that was once plugged in and then runs on battery has every print block for up to 100 ms once four lines are queued. (f) This firmware prints about 90 lines a minute from the display and pool tasks; unplugged, the display task would lose a tenth of its time and the pool task would stall about 1.5 s on every job and 100 ms on every share. `(bool)Serial` stayed true after unplugging and would have mislabelled every log entry as "USB present".

**How.** `Serial.setTxTimeoutMs(5)` after `Serial.begin()`: the stall per line is capped at 5 ms, and concurrent prints still wait their turn when a logger is attached. For the flag use `(bool)Serial && Serial.availableForWrite() > 0`, which goes false within seconds of unplugging because the ring stays full. Note that this says "a host is reading", which also goes false while a plugged-in port is simply not open. `Serial.flush()` is the exception to the timeout: in 2.0.14 it loops until the transmit ring is empty, with no deadline (b), so with no host reading it never returns, and a host that stops reading between a "host present" check and the call strands the caller just the same. Keep it out of any path that must reach deep sleep; a bounded delay after the last print lets a reading host drain a 256-byte ring and costs an unplugged board nothing (i).

## Practice 5: cut off high and sleep, never brown out

**What.** Below a chosen cell voltage, sustained long enough to exclude load dips, stop the application, save its state, show a notice, turn the display off, and deep-sleep with a periodic wake that only resumes once the cell is well above the cutoff.

**Why.** This board has no power switch and the battery MOSFET is not under firmware control, so deep sleep is the lowest state firmware can reach. Without a guard, the buck holds 3.3 V until the cell is deep in discharge, then the brownout detector resets the chip on the sagging rail, it reboots, browns out again, and so on until the cell's protection trips, if it has one. Three consequences: each brownout writes a reset-log entry and the ring from Practice 1 of the debugging guide is flushed of anything useful; NVS writes during a sagging rail are the realistic path to a corrupted config; and a cell without protection is over-discharged (i). The cutoff chosen here is 3.80 V measured under the mining load, which leaves roughly half the charge in the cell at about the storage voltage lithium chemistry ages slowest at, and keeps the board far from the brownout region. The resume threshold is 3.95 V, so the resting-voltage bounce after the load disappears cannot restart the application into an immediate second shutdown; (f) the cell read 4.166 V under load and 4.213 V ten minutes later resting on the charger, which shows how far a reading moves once the load is gone and the charger takes over; it is not a measurement of the resting bounce at the 3.80 V cutoff on battery alone, which has not been made (i).

**How.** The sequence that worked, in order (f):

1. Sample every 15 s in the logging task; act when the cell has read below the cutoff continuously for a minute by the monotonic clock, not after a count of samples, because the sampler shortens its interval before a log boundary and four consecutive samples can span as little as 31 s (i). The guard must not wait for the clock: a battery boot that never reaches NTP still has to shut down, so only the log entry is gated on time (i).
2. Write a final log entry stamped with the real time and a shutdown flag.
3. Suspend the tasks that draw and talk to the network (`xTaskGetHandle` by name, `vTaskSuspend`), wait 300 ms for any display transfer in flight to finish. `vTaskSuspend` stops a task wherever it is, holding whatever mutex it had (the display bus, a file, the heap), and the 300 ms only covers a transfer already started; a task that stops itself on a flag at a safe point, with a bounded wait here, is the stricter form (i).
4. Save application state (here the mining statistics).
5. Draw a full-screen notice with the voltage, the resume threshold and "BOOT wakes"; leave it up for 8 s.
6. `WiFi.disconnect(true)`, `WiFi.mode(WIFI_OFF)`.
7. Panel off: DCS display-off (0x28) then sleep-in (0x10); then drive the panel-enable GPIO low and hold it across sleep with `gpio_hold_en()` and `gpio_deep_sleep_hold_en()` (e). On this board GPIO38 is the AMOLED supply enable on V2.0 boards and only a green LED on V1.0, so driving it low is right for both.
8. Record "asleep for low battery" in `RTC_NOINIT_ATTR` memory, arm a timer wake (10 min) and an `ext0` wake on the BOOT button (GPIO0 low), `esp_deep_sleep_start()`.
9. At every boot, first thing after `Serial.begin()`: if the wake cause is the timer or the button and the RTC flag is set, read the cell with the panel-enable hold still in place, so a ten-minute check never floats the supply enable. Below the resume threshold, go straight back to sleep without starting Wi-Fi, the display, the application tasks or the reset-log entry, so ten-minute checks do not flush the ring. Above it, clear the flag, release the hold (`gpio_deep_sleep_hold_dis()`, `gpio_hold_dis()`) and boot normally; here the pin goes back to input because the display driver drives it moments later, and on a board where nothing does, leave it an output driven low until something does (i); the reset log then records one "deep-sleep wake". Before re-arming `ext0`, wait for the button to be released: the wake is level-triggered, so sleeping while BOOT is still held wakes the chip at once (e). Two details: after an `ext0` wake the pad is still configured as RTC IO, so read it through `rtc_gpio_get_level()` or call `rtc_gpio_deinit()` first (e); and bound the wait, because a stuck button or a grounded GPIO0 would otherwise keep a flat cell awake for good. After a few seconds still low, re-arm the timer alone and sleep; the button gets another chance on the next check (i).

(f) Triggered on the bench with a `battery sleep confirm` console command: the notice printed, the USB port vanished 6 s after the command, the timer wake came 9 min 52 s later, the check read 4.166 V, and the board booted normally with the display back, the pool subscribed and the reset log showing boot #44 as a deep-sleep wake. Residual drain while asleep: LilyGo quotes about 230 µA for the board (h), the always-connected 200 kΩ divider adds 19 µA, and the ten-minute checks average well under 0.1 mA (i). From a 3.80 V cutoff that is weeks before the cell matters, so the operating rule is "charge within a few weeks of a shutdown". A longer wake interval halves the check cost at the price of resume latency; the button covers the impatient case.

## Practice 6: budget the load you add, and say what the battery is for

**What.** Decide whether the cell is backup or primary power, and make the power-hungry choices on purpose.

**Why.** (f) This appliance keeps both cores hashing and, after the WiFi guide's `WiFi.setSleep(false)`, the radio awake; the latter took ping latency from 119 ms average with 400 ms spikes to 10 ms average with a 16 ms maximum, and costs tens of milliamps continuously. LilyGo quotes 90 to 230 mA for the board with Wi-Fi on at 240 MHz (h) before the application's own load. On a cell of a few thousand milliamp-hours that is hours, not days: the battery here rides through outages and lets the board move between rooms, and the firmware says so in its shutdown notice. A device meant to live on battery would make the opposite choices (modem sleep on, one core, a dimmer panel, a longer logging interval) and would want a fuel gauge rather than a divider.

**How.** Budget the sleeping board too, if it ever sleeps for long: the chip's own deep-sleep figure is microamps, but a regulator's quiescent current, a USB bridge chip left on the rail, a power LED and the sense divider all stay on. The 100 k / 100 k divider here bleeds 21 µA from a full cell on its own, and a bridge chip or an LED is milliamps (i), so a board that will spend its life asleep needs those behind a switch, and a wake that reconnects Wi-Fi costs about a second at radio current, which is more than a long sleep saves if it happens often (i). Measure, do not estimate: the 5-minute log gives the discharge slope directly on the first unplugged run, and the slope in millivolts per hour read against the cell's discharge curve gives the average current to perhaps twenty percent, since the curve is for one load and one temperature (i); a shunt or a fuel gauge measures it. Put the runtime expectation in the notice and the documentation.

## Reference implementation (trimmed)

Sampler with the guard, arduino-esp32 2.0.14:

```cpp
#include <driver/rtc_io.h>                                   // rtc_gpio_get_level() for the wake pad
static const uint32_t PERIOD_S = 300, CHECK_S = 15;
static RTC_NOINIT_ATTR uint32_t rtcLowBattSleep;          // 0xB0B0B0B0 while in the low-battery sleep loop

static bool usbHostReading() { return (bool)Serial && Serial.availableForWrite() > 0; }

static void sampler(void*) {
    uint32_t lowSince = 0, lastBoundary = 0;
    for (;;) {
        bool clock = clockIsSet();                                      // NTP flag && time(NULL) > 1600000000
        time_t now = time(NULL);
        uint32_t toBoundary = clock ? PERIOD_S - now % PERIOD_S : CHECK_S;
        vTaskDelay(((toBoundary < CHECK_S ? toBoundary : CHECK_S) * 1000) / portTICK_PERIOD_MS);
        clock = clockIsSet();                                           // NTP may have arrived during the delay
        now = time(NULL);
        uint16_t mv = readMilliVolts();                                 // 16 x analogReadMilliVolts x 2 x cal
        if (mv < BATT_CUTOFF_MV) {                                      // the guard never waits for the clock
            if (!lowSince) lowSince = millis() | 1;                     // elapsed time, not a sample count: intervals vary near a boundary
            else if (millis() - lowSince >= 60000) shutdown(mv);
        } else lowSince = 0;
        uint32_t boundary = (uint32_t)(now - now % PERIOD_S);
        if (clock && now % PERIOD_S < CHECK_S && boundary != lastBoundary) {   // the log does (debugging guide, Practice 11);
            writeEntry({ boundary, mv, flags(), 0 });                   // one entry per boundary, since a 15 s delay can wake at +14 s
            lastBoundary = boundary;
        }
    }
}

static void shutdown(uint16_t mv) {
    if (clockIsSet()) writeEntry({ (uint32_t)time(NULL), mv, FLAG_SHUTDOWN, 0 });   // no 1970 stamps (Practice 3)
    TaskHandle_t t;
    if ((t = xTaskGetHandle("Monitor"))) vTaskSuspend(t);
    if ((t = xTaskGetHandle("Stratum"))) vTaskSuspend(t);
    vTaskDelay(300 / portTICK_PERIOD_MS);
    saveState();
    drawLowBatteryScreen(mv);  vTaskDelay(8000 / portTICK_PERIOD_MS);
    WiFi.disconnect(true);     WiFi.mode(WIFI_OFF);
    panelOff();                                              // DCS 0x28 then 0x10
    pinMode(PANEL_EN, OUTPUT); digitalWrite(PANEL_EN, LOW);
    gpio_hold_en((gpio_num_t)PANEL_EN); gpio_deep_sleep_hold_en();
    rtcLowBattSleep = 0xB0B0B0B0;
    esp_sleep_enable_timer_wakeup(600ULL * 1000000ULL);
    esp_sleep_enable_ext0_wakeup(GPIO_NUM_0, 0);
    vTaskDelay(100 / portTICK_PERIOD_MS);                    // let a reading host drain the 256-byte ring; never flush() here, it has no deadline (b)
    esp_deep_sleep_start();
}

void bootCheck() {                                           // first thing in setup(), after Serial.begin()
    auto cause = esp_sleep_get_wakeup_cause();
    bool fromSleep = rtcLowBattSleep == 0xB0B0B0B0 && (cause == ESP_SLEEP_WAKEUP_TIMER || cause == ESP_SLEEP_WAKEUP_EXT0);
    if (fromSleep && readMilliVolts() < BATT_RESUME_MV) {        // still low: the panel-enable hold stays in place
        uint32_t t0 = millis();                                   // the pad is still RTC IO after an ext0 wake (e); bounded wait
        while (rtc_gpio_get_level(GPIO_NUM_0) == 0 && millis() - t0 < 5000) delay(10);
        esp_sleep_enable_timer_wakeup(600ULL * 1000000ULL);
        if (rtc_gpio_get_level(GPIO_NUM_0) != 0) esp_sleep_enable_ext0_wakeup(GPIO_NUM_0, 0);   // still held: timer only, level wake would fire at once
        esp_deep_sleep_start();
    }
    rtcLowBattSleep = 0;                                          // normal boot: only now release the hold
    gpio_deep_sleep_hold_dis(); gpio_hold_dis((gpio_num_t)PANEL_EN); pinMode(PANEL_EN, INPUT);
}
```

Serial startup:

```cpp
Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
Serial.setTxTimeoutMs(5);     // never stall a task more than 5 ms per print once the host is gone
#endif
bootCheck();
```

## Pre-flight checklist

- Schematic read: charger part and programmed current, whether the charger has a thermistor input (the TP4065 does not), charge/USB signals that reach a GPIO (or not), sense divider and pin, regulator type and dropout, power-path behaviour with both sources, RTC present or not.
- Cell sensed on ADC1 with calibrated millivolt reads, averaged; one multiplier in NVS, set against a meter at the same instant, ideally unplugged.
- Cell log on fixed boundaries after NTP, in a ring that survives reboots; dump over the console with a temporary priority boost; shutdown writes a flagged final entry.
- USB serial transmit timeout set short at startup; "USB present" derived from the buffer draining, not the connected flag.
- Low-battery cutoff chosen under load with a debounce by elapsed time; resume threshold above it; the sequence saves state, notifies, powers the panel down with the enable pin held, sleeps with timer and button wakes; the wake check runs before everything else and does not write reset-log entries while it loops.
- Bench-tested with a console command that runs the shutdown on demand; the wake and the display's return confirmed.
- Load budget written down: what the radio, cores and panel cost, and what the battery is for.

## Common mistakes to avoid

- Trusting a listing or a library for the charger and sense circuit of a board variant. Read the schematic.
- Charging at the board's programmed current inside a warm enclosure on a charger with no thermistor input, and expecting something to stop it.
- Reading the cell on an ADC2 pin while Wi-Fi is up. The core returns 0 V, and on 3.3.12 says nothing.
- Blaming firmware for brownout resets on battery before checking the regulator's dropout against the cell's voltage.
- Budgeting deep sleep from the chip's datasheet figure while the regulator, a bridge chip, an LED and the divider stay on the rail.
- Calling `Serial.flush()` on the way into deep sleep: with no host reading it never returns, and a "host present" check a moment earlier does not make it safe.
- Waiting without a deadline for the BOOT button to be released before re-arming a level-triggered wake.
- Gating the low-voltage guard on NTP; only the log entry should wait for the clock.
- Calibrating against a meter reading from a minute earlier while the cell is floating on the charger.
- Logging samples before NTP, or stamping them with the wake time instead of the boundary.
- Leaving the USB serial timeout at the core's default and wondering why everything got slower on battery.
- Letting the brownout detector be the low-battery policy.
- Forgetting to release a GPIO hold at boot: the panel stays dark after a resume.
- Letting the ten-minute wake checks write reset-log entries.

## Sources

Links as of 2026-11-03; not re-fetched for this document.

- LilyGo-AMOLED-Series: schematics (`schematic/T-Display-S3-AMOLED-Touch.pdf`), pin tables and the `LilyGo_AMOLED` library (`getBattVoltage`, board tables): https://github.com/Xinyuan-LilyGO/LilyGo-AMOLED-Series
- arduino-esp32 2.0.14: `cores/esp32/HWCDC.cpp` (transmit timeout, connected flag, bus reset), `cores/esp32/esp32-hal-adc.c` (`analogReadMilliVolts`): https://github.com/espressif/arduino-esp32/tree/2.0.14
- ESP-IDF 4.4 Programming Guide, ESP32-S3: Sleep Modes (deep sleep, wake sources; "after wake up from sleep, IO pad used for wakeup will be configured as RTC IO", `rtc_gpio_deinit`), GPIO (`gpio_hold_en`, `gpio_deep_sleep_hold_en`), ADC (ADC2 and Wi-Fi, attenuation ranges): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/; the ESP32 ADC page of the same release (`ESP_ERR_TIMEOUT` once `esp_wifi_start()`): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32/api-reference/peripherals/adc.html; ESP-IDF v5.5.1 ADC calibration (1000 to 1200 mV reference): https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32/api-reference/peripherals/adc_calibration.html
- arduino-esp32 3.3.12 `cores/esp32/esp32-hal-adc.c` (`analogRead` returns 0 on a failed read without logging; `analogReadMilliVolts` through `adc_cali`): https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c
- TP4065 datasheet, NanJing Top Power ASIC, REV_2.3, read 2026-11-04 (five-pin SOT-23 pin list, R_PROG = 1050 / I_BAT above 0.2 A, 500 mA at 2.1 kΩ, thermal regulation of the die): https://www.lcsc.com/product-detail/C113540.html (datasheet link on the page)
- The NerdMiner_v2 fork these notes come from (`src/battlog.cpp`, `src/SerialConfig.cpp`) is in a private repository; upstream is https://github.com/BitMaker-hub/NerdMiner_v2.
