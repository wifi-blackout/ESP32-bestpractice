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

**Why.** Listings and forum posts disagree, and a library that "supports the battery" may support a different variant. (h) On this board: the charger is a TP4065 linear single-cell charger with a 2.2 kΩ program resistor, which is roughly 0.5 A, so a cell under about 1000 mAh is charged above 1C; its CHRG pin drives a red LED only. The cell goes through a 100 k / 100 k divider to GPIO4, which is ADC1 channel 3. VBUS is not sensed anywhere, there is no fuel gauge and no real-time clock. USB and battery both feed one buck regulator, USB through a Schottky diode and the battery through a P-channel MOSFET that USB turns off, so plugging USB into a board that has a battery does not reset it, while a board without a battery power-cycles on every plug (f). The library's `isCharging()` and `isBatteryConnect()` return false for this variant because there is nothing to ask; the Plus variant has a BQ25896 charger on I2C and a PCF85063 RTC, and the library's battery functions exist for it. Retail pages said TP4065, forum posts said TP4056; the schematic settled it.

**How.** Write the findings down next to the pin map (see the [board inventory](../../board/reports/ESP32%20board%20inventory.md) note), and design against what is really there: here, voltage only, inferred everything else.

## Practice 2: read the cell with ADC1 and calibrate once against a meter

**What.** Use an ADC1 pin, 11 dB attenuation, the core's calibrated millivolt read averaged over a handful of samples, multiply by the divider ratio, and store one multiplier in NVS set from a meter reading taken at the same moment.

**Why.** ADC2 is unusable while Wi-Fi is on, ADC1 is fine (e). The eFuse-calibrated `analogReadMilliVolts()` is good to about a percent, the two divider resistors add up to another percent, and a single multiplier absorbs both (i). (f) Sixteen averaged reads were stable to ±1 mV and 0.5 percent low against the meter; the stored factor was 1.0051 from one pairing and 1.0044 from another five minutes later, a 3 mV difference, below the spread. The trap is timing: on the charger the cell floats and moves, the meter read 4.209, 4.187 and 4.176 V over ten minutes while the board's own reads tracked the same drift, so a calibration paired with a reading from two minutes earlier is off by more than the error it corrects.

**How.** `analogSetPinAttenuation(pin, ADC_11db)` once, then average sixteen `analogReadMilliVolts(pin)` and multiply by two for a 1:1 divider. Keep a `battery cal <volts>` console command that samples now and stores `meter / raw` in NVS; print the factor in `status`. Calibrate on battery with USB unplugged if you can, when the voltage moves slowly.

## Practice 3: log the cell on a fixed cadence into a ring that survives reboots

**What.** Sample on the clock's 5-minute boundaries, after NTP has set the clock, into a fixed-size ring file on SPIFFS; scan it at boot to continue after the newest entry; dump it over the console as CSV.

**Why.** A battery curve is only useful if it spans reboots, OTA updates and crashes, and if every point has a real time. (f) The ring here is 17 280 entries of 8 bytes, 60 days at 5 minutes, in 135 KB of an 896 KB SPIFFS partition; the sampler is a 4 KB-stack task at priority 2 on the core that already runs the display and the network stack. Entries hold the boundary epoch, millivolts and two flags (USB host reading, Wi-Fi up). Erased flash reads 0xFF, so a slot whose epoch is 0xFFFFFFFF is empty; the boot scan finds the newest epoch and resumes at the next slot. Waiting for NTP is the [debugging guide's Practice 11](../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md#practice-11-never-write-a-time-series-record-with-a-clock-you-have-not-trusted-yet): the cost was at most a few minutes after a power-on, and the first entry after each of today's reboots was correctly stamped because the S3 keeps system time across software and watchdog resets (b).

**How.** Open the file with mode `"r+"`, seek to the slot and write 8 bytes; one flash page per sample. Guard file access with a mutex shared by the sampler and the console dump. For the dump, raise the console task's priority above the display and network tasks for the duration, then restore it: the dump of 17 280 lines is a second or two over USB and it should win while it runs, and only then. Stamp samples with the boundary itself, not the wake time, and skip a sample whose boundary equals the newest entry's, which happens when the clock steps.

## Practice 4: USB serial does not know the cable was pulled

**What.** On the ESP32-S3's built-in USB Serial/JTAG port, set a short transmit timeout at startup, and detect "a host is reading" by whether the transmit buffer drains, not by the core's connected flag.

**Why.** (b) In arduino-esp32 2.0.14 `HWCDC` starts with a transmit timeout of 0 so an unplugged board never blocks, sets it to 100 ms the first time a host drains the port, and only clears its connected flag on a USB bus reset, which pulling the cable does not produce. The transmit ring is 256 bytes. So a board that was once plugged in and then runs on battery has every print block for up to 100 ms once four lines are queued. (f) This firmware prints about 90 lines a minute from the display and pool tasks; unplugged, the display task would lose a tenth of its time and the pool task would stall about 1.5 s on every job and 100 ms on every share. `(bool)Serial` stayed true after unplugging and would have mislabelled every log entry as "USB present".

**How.** `Serial.setTxTimeoutMs(5)` after `Serial.begin()`: the stall per line is capped at 5 ms, and concurrent prints still wait their turn when a logger is attached. For the flag use `(bool)Serial && Serial.availableForWrite() > 0`, which goes false within seconds of unplugging because the ring stays full. Note that this says "a host is reading", which also goes false while a plugged-in port is simply not open.

## Practice 5: cut off high and sleep, never brown out

**What.** Below a chosen cell voltage, sustained long enough to exclude load dips, stop the application, save its state, show a notice, turn the display off, and deep-sleep with a periodic wake that only resumes once the cell is well above the cutoff.

**Why.** This board has no power switch and the battery MOSFET is not under firmware control, so deep sleep is the lowest state firmware can reach. Without a guard, the buck holds 3.3 V until the cell is deep in discharge, then the brownout detector resets the chip on the sagging rail, it reboots, browns out again, and so on until the cell's protection trips, if it has one. Three consequences: each brownout writes a reset-log entry and the ring from Practice 1 of the debugging guide is flushed of anything useful; NVS writes during a sagging rail are the realistic path to a corrupted config; and a cell without protection is over-discharged (i). The cutoff chosen here is 3.80 V measured under the mining load, which leaves roughly half the charge in the cell at about the storage voltage lithium chemistry ages slowest at, and keeps the board far from the brownout region. The resume threshold is 3.95 V, so the resting-voltage bounce after the load disappears cannot restart the application into an immediate second shutdown; (f) the cell went from 4.166 V under load to 4.213 V after ten minutes resting on the charger, which is exactly that bounce.

**How.** The sequence that worked, in order (f):

1. Sample every 15 s in the logging task; count consecutive reads below the cutoff and act on the fourth, one minute below.
2. Write a final log entry stamped with the real time and a shutdown flag.
3. Suspend the tasks that draw and talk to the network (`xTaskGetHandle` by name, `vTaskSuspend`), wait 300 ms for any display transfer in flight to finish.
4. Save application state (here the mining statistics).
5. Draw a full-screen notice with the voltage, the resume threshold and "BOOT wakes"; leave it up for 8 s.
6. `WiFi.disconnect(true)`, `WiFi.mode(WIFI_OFF)`.
7. Panel off: DCS display-off (0x28) then sleep-in (0x10); then drive the panel-enable GPIO low and hold it across sleep with `gpio_hold_en()` and `gpio_deep_sleep_hold_en()` (e). On this board GPIO38 is the AMOLED supply enable on V2.0 boards and only a green LED on V1.0, so driving it low is right for both.
8. Record "asleep for low battery" in `RTC_NOINIT_ATTR` memory, arm a timer wake (10 min) and an `ext0` wake on the BOOT button (GPIO0 low), `esp_deep_sleep_start()`.
9. At every boot, first thing after `Serial.begin()`: release the hold (`gpio_deep_sleep_hold_dis()`, `gpio_hold_dis()`), put the pin back to input, and if the wake cause is the timer or the button and the RTC flag is set, read the cell. Below the resume threshold, go straight back to sleep without starting Wi-Fi, the display, the application tasks or the reset-log entry, so ten-minute checks do not flush the ring. Above it, clear the flag and boot normally; the reset log then records one "deep-sleep wake".

(f) Triggered on the bench with a `battery sleep confirm` console command: the notice printed, the USB port vanished 6 s after the command, the timer wake came 9 min 52 s later, the check read 4.166 V, and the board booted normally with the display back, the pool subscribed and the reset log showing boot #44 as a deep-sleep wake. Residual drain while asleep: LilyGo quotes about 230 µA for the board (h), the always-connected 200 kΩ divider adds 19 µA, and the ten-minute checks average well under 0.1 mA (i). From a 3.80 V cutoff that is weeks before the cell matters, so the operating rule is "charge within a few weeks of a shutdown". A longer wake interval halves the check cost at the price of resume latency; the button covers the impatient case.

## Practice 6: budget the load you add, and say what the battery is for

**What.** Decide whether the cell is backup or primary power, and make the power-hungry choices on purpose.

**Why.** (f) This appliance keeps both cores hashing and, after the WiFi guide's `WiFi.setSleep(false)`, the radio awake; the latter took ping latency from 119 ms average with 400 ms spikes to 10 ms average with a 16 ms maximum, and costs tens of milliamps continuously. LilyGo quotes 90 to 230 mA for the board with Wi-Fi on at 240 MHz (h) before the application's own load. On a cell of a few thousand milliamp-hours that is hours, not days: the battery here rides through outages and lets the board move between rooms, and the firmware says so in its shutdown notice. A device meant to live on battery would make the opposite choices (modem sleep on, one core, a dimmer panel, a longer logging interval) and would want a fuel gauge rather than a divider.

**How.** Measure, do not estimate: the 5-minute log gives the discharge slope directly on the first unplugged run, and the slope in millivolts per hour against the cell's datasheet curve is the real current. Put the runtime expectation in the notice and the documentation.

## Reference implementation (trimmed)

Sampler with the guard, arduino-esp32 2.0.14:

```cpp
static const uint32_t PERIOD_S = 300, CHECK_S = 15;
static RTC_NOINIT_ATTR uint32_t rtcLowBattSleep;          // 0xB0B0B0B0 while in the low-battery sleep loop

static bool usbHostReading() { return (bool)Serial && Serial.availableForWrite() > 0; }

static void sampler(void*) {
    while (!clockIsSet()) vTaskDelay(5000 / portTICK_PERIOD_MS);   // NTP flag && time(NULL) > 1600000000
    uint32_t lowCount = 0;
    for (;;) {
        time_t now = time(NULL);
        uint32_t toBoundary = PERIOD_S - now % PERIOD_S;
        vTaskDelay(((toBoundary < CHECK_S ? toBoundary : CHECK_S) * 1000) / portTICK_PERIOD_MS);
        now = time(NULL);
        uint16_t mv = readMilliVolts();                                 // 16 x analogReadMilliVolts x 2 x cal
        if (mv < BATT_CUTOFF_MV) { if (++lowCount >= 4) shutdown(mv); } else lowCount = 0;
        if (now % PERIOD_S < CHECK_S)
            writeEntry({ (uint32_t)(now - now % PERIOD_S), mv, flags(), 0 });
    }
}

static void shutdown(uint16_t mv) {
    writeEntry({ (uint32_t)time(NULL), mv, FLAG_SHUTDOWN, 0 });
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
    Serial.flush(); esp_deep_sleep_start();
}

void bootCheck() {                                           // first thing in setup(), after Serial.begin()
    auto cause = esp_sleep_get_wakeup_cause();
    gpio_deep_sleep_hold_dis(); gpio_hold_dis((gpio_num_t)PANEL_EN); pinMode(PANEL_EN, INPUT);
    bool fromSleep = rtcLowBattSleep == 0xB0B0B0B0 && (cause == ESP_SLEEP_WAKEUP_TIMER || cause == ESP_SLEEP_WAKEUP_EXT0);
    if (!fromSleep) { rtcLowBattSleep = 0; return; }
    if (readMilliVolts() >= BATT_RESUME_MV) { rtcLowBattSleep = 0; return; }
    /* panel off + hold, re-arm wakes, esp_deep_sleep_start() as above */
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

- Schematic read: charger part and programmed current, charge/USB signals that reach a GPIO (or not), sense divider and pin, power-path behaviour with both sources, RTC present or not.
- Cell sensed on ADC1 with calibrated millivolt reads, averaged; one multiplier in NVS, set against a meter at the same instant, ideally unplugged.
- Cell log on fixed boundaries after NTP, in a ring that survives reboots; dump over the console with a temporary priority boost; shutdown writes a flagged final entry.
- USB serial transmit timeout set short at startup; "USB present" derived from the buffer draining, not the connected flag.
- Low-battery cutoff chosen under load with a debounce; resume threshold above it; the sequence saves state, notifies, powers the panel down with the enable pin held, sleeps with timer and button wakes; the wake check runs before everything else and does not write reset-log entries while it loops.
- Bench-tested with a console command that runs the shutdown on demand; the wake and the display's return confirmed.
- Load budget written down: what the radio, cores and panel cost, and what the battery is for.

## Common mistakes to avoid

- Trusting a listing or a library for the charger and sense circuit of a board variant. Read the schematic.
- Reading the cell on an ADC2 pin while Wi-Fi is up.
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
- ESP-IDF 4.4 Programming Guide, ESP32-S3: Sleep Modes (deep sleep, wake sources), GPIO (`gpio_hold_en`, `gpio_deep_sleep_hold_en`), ADC (ADC2 and Wi-Fi): https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/
- TP4065 charge-current formula: not read for this document; the "roughly 0.5 A" figure is from the TP4054/TP4056 family and should be checked against the datasheet.
- The NerdMiner_v2 fork these notes come from (`src/battlog.cpp`, `src/SerialConfig.cpp`) is in a private repository; upstream is https://github.com/BitMaker-hub/NerdMiner_v2.
