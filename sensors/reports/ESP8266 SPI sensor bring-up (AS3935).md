# ESP8266 SPI sensor bring-up: an AS3935 lightning detector that ran for months on a broken link

This note is a case study of one field project: a D1 Mini (ESP8266) reading a SparkFun AS3935 lightning sensor over SPI and serving a strike log over HTTP ("the lightning logger"). The firmware had been through several rounds of bug fixing aimed at the sensor's interrupt handling, and it produced a plausible log: about ten strikes a day, each with an energy value. A review of how the firmware talks to the chip found the link itself was wrong in four ways, and the log's own shape had been saying so.

The short version: `SPI.begin()` on this core gives you mode 0 at 1 MHz and says nothing; the AS3935 wants mode 1. In mode 0 the reads that were checked came back correct, and no write could set bit 0 of a register; what else the writes altered is not known. The project had documented the result as a silicon defect. Nothing about a sensor's output can be trusted until every bit of the link has been written and read back, and a log with no variety in a field is a finding, not a quiet day.

## How to read this note

- **(b) core does.** Verified by reading ESP8266 Arduino core **3.1.2** (`ARDUINO_ESP8266_GIT_VER 0x210897ef`), as installed by PlatformIO `framework-arduinoespressif8266 3.30102.0`. Line numbers refer to `libraries/SPI/`.
- **(h) datasheet.** ams AS3935 Franklin Lightning Sensor IC datasheet, **[v1-04] 2016-Jan-13**, read 2026-12-14; page numbers are the printed footer pages. The ScioSense reissue (version 1-05, 2026-08) was compared on every passage cited here and reads the same. Where the support is ams application note AS3935-AN04 (Hardware Design Guide, revision 1.2) and not the datasheet, the text says so. Register byte values such as `0x24` are derived here from the bit defaults in Figure 23 (p19): the datasheet prints no bytes.
- **(p) project.** The lightning logger's source and its own maintenance notes, before and after firmware v3.4.0.
- **(f) field.** Read from the one device over its HTTP API on 2026-12-13 and 2026-12-14, before and after the firmware change, and on 2026-12-22, during a storm.
- **(i) inference.** A conclusion drawn here from the above.

## The device before the review (f, p)

| Observation | Value |
|---|---|
| RF strikes in the 500-entry ring with a distance estimate | 0 of 500; lifetime counters (1,806 strikes) had never recorded a closest or farthest distance |
| RF strikes with an optical flash seen by the co-located light sensor | 0 of 500 |
| Strikes whose local hour was 02 | 430 of 500, most in the minutes 02:07 to 02:09, on 44 of the 45 days that logged any strike (the log spans 46 calendar days) |
| Disturber interrupts | 8,484,987 in 669,743 s of uptime, about 12.7 per second |
| Register 0x02 | `0x82` (bit 6 clear) |
| Project note | "TUN_CAP bit 0 stuck at 0" and "WDTH bit 0 stuck at 0", recorded as silicon quirks of this board |

## Practice 1: set SPI mode, bit order and clock from the datasheet, in a transaction

**What.** Wrap every bus access in `SPI.beginTransaction(SPISettings(hz, MSBFIRST, mode))` with values taken from the part's datasheet. Never rely on `SPI.begin()` alone.

**Why.**

- **(b)** `SPIClass::begin()` sets the pins, calls `setFrequency(1000000)` and writes `SPI1U = SPIUMOSI | SPIUDUPLEX | SPIUSSE` (`SPI.cpp:65-87`). It never calls `setDataMode()`. `SPIUSME`, the bit `setDataMode()` sets for CPHA=1 (`SPI.cpp:169-173`), is clear, so the bus is in mode 0.
- **(b)** A default-constructed `SPISettings()` is 1 MHz, **`LSBFIRST`**, mode 0 (`SPI.h:45`). Passing `SPISettings()` to `beginTransaction()` is not the same as not calling it.
- **(b)** For CPOL=1 the core inverts CPHA "to ensure same behavior as SAM, AVR and Intel Boards" (`SPI.cpp:164-167`, issues 2416 and 2418), and the CPOL write carries a `todo test whether it is correct` comment (`:175-180`). Modes 2 and 3 deserve a scope trace on this core.
- **(b)** `endTransaction()` is empty (`SPI.cpp:149-150`): the settings of the last transaction stay on the bus for whatever uses it next.
- **(h)** The datasheet calls the interface "standard SPI (Mode 1)" with a maximum clock of 2 MHz (p20), and says data is sampled on the falling edge of SCLK, "CPHA=1" (p21). It never writes CPOL; clock idle low follows from "Mode 1" and the timing drawing (Figure 29, p23). The clock "should NOT be identical to the resonance frequency of the antenna (500kHz)" (p20).
- **(p)** The lightning logger, and both of its earlier firmware variants, called `SPI.begin()` and then `SPI.transfer()` with no settings at all.

**How.**

```cpp
static const uint32_t SENSOR_SPI_HZ = 1000000;       // datasheet max 2 MHz; 1 MHz was already proven on this wiring
static uint8_t sensorSpiMode = SPI_MODE1;            // datasheet p20: "Mode 1"

uint8_t readRegister(uint8_t reg) {
  SPI.beginTransaction(SPISettings(SENSOR_SPI_HZ, MSBFIRST, sensorSpiMode));
  digitalWrite(CS_PIN, LOW);
  SPI.transfer(reg | 0x40);                          // AS3935 read: mode bits 01
  uint8_t v = SPI.transfer(0x00);
  digitalWrite(CS_PIN, HIGH);
  SPI.endTransaction();
  return v;
}
```

**(h)** On ending a read, the datasheet's text says CS "needs to be toggled high-low-high to terminate the READ command", and its drawing of a read shows one rising edge of CS, labelled as the end of read mode (p23, Figure 29). The helper above follows the drawing: CS high before, low for the frame, high after, with no extra pulse. Reads made this way returned the documented reset values on this board **(f)**; a second pulse was not tried.

## Practice 2: prove the link bit by bit, and remember that working reads prove nothing about writes

**What.** At boot, after reset, read the part's documented reset values, then write every documented writable bit you will ever use both ways, set and clear, bit 0 included, and read each back. Leave undocumented bits as they were. Keep the result and publish it with the device's health data.

**Why.**

- **(f)** In mode 0 the chip returned correct reset values and plausible register contents for months. Only writes were damaged: bit 0, the last bit of the frame, could not be set. Whether other bits arrived as sent was not established (Practice 3).
- **(f)** With mode 1, the same board on the same wiring passed a bit-0 write-and-read-back on register 0x01 on first boot.
- **(i)** A wrong-mode bus fails at the clock edges where master and slave disagree about when data is valid. That can spare whole bytes and take one bit, in one direction. A link test that only reads, or only writes values that happen to be even, passes.

**How.** The logger now does this in its init and reports `{responding, spiMode, bit0Writable}` in its stats endpoint **(p)**:

```cpp
static bool probeDefaults() {                        // AS3935 after PRESET_DEFAULT
  return readRegister(0x00) == 0x24 && (readRegister(0x02) & 0x0F) == 0x02;
}

sensorSpiMode = SPI_MODE1;
writeRegister(0x3C, 0x96); delay(2);                 // PRESET_DEFAULT
bool responding = probeDefaults();
if (!responding) {                                   // fall back, loudly, rather than run blind
  sensorSpiMode = SPI_MODE0;
  writeRegister(0x3C, 0x96); delay(2);
  responding = probeDefaults();
}
uint8_t r = readRegister(0x01);
writeRegister(0x01, r | 0x01);
bool bit0Writable = readRegister(0x01) == (uint8_t)(r | 0x01);
writeRegister(0x01, r);
```

The fallback to mode 0 is there so a wrong hypothesis could not leave the device worse than before. It was not taken.

**(i)** Three weaknesses in this code as deployed, found when the note was reviewed. `probeDefaults()` only reads, and this note's own finding is that reads were correct in mode 0, so it passes in either mode and cannot choose between them: the write test is the only thing here that tells the modes apart, and a probe meant to pick the mode has to run it in each. And the test ORs bit 0 in, which proves nothing if the bit was already set; flip the bit under test (`r ^ 0x01`), read it back, then restore. Do not write a whole-byte complement: bit 7 of register 0x01 is not a documented field (p19). And it tests bit 0 only, where this practice asks for every documented writable bit: the test was written for the fault already suspected.

## Practice 3: a defect that follows the frame, not the function, is the link

**What.** Before recording a "stuck bit" as a property of the silicon, list every field it affects and ask what they have in common.

**Why.**

- **(p)** The project's notes listed the antenna tuning capacitor (register 0x08 bits 3:0) and the watchdog threshold (register 0x01 bits 3:0) as each having a stuck bit 0, and its sweep table avoided odd spike-rejection values (register 0x02 bits 3:0) for the same reason. Three unrelated functions, one thing in common: each field's bit 0 is bit 0 of its register, the last bit clocked in a write.
- **(i)** Silicon defects are local to a circuit. A fault that appears at the same bit position of every register is in the transport.
- **(f)** After the mode change the antenna calibration chose capacitor code 12 where it had chosen 6, and measured 31,220 Hz against a 31,250 Hz target; the project's notes record the old result as also 30 Hz from target **(p)**. **(i)** One reading is that mode 0 stored written values shifted left by one bit (6 stored as 12), which would also leave a zero in bit 0. Against it: a shift of the frame would move the register address too, and the writes did reach the registers they were aimed at. The mechanism is open. It needs no logic analyser to settle: on the old mode, write each value 0 to 15 to register 0x08, read each back (reads were sound in mode 0), and tabulate written against stored. Until then the safe statement is only that the tuned settings were not what was displayed.
- **(f)** The consequence was immediate. The configuration the device had been running (indoor gain, noise floor 1, watchdog 2, spike rejection 2) produced 40 strikes and 46 disturbers in 40 s once the link was correct. The project's documented baseline (outdoor gain, 2/2/2) then produced 0 strikes and 1 disturber in 60 s.

**How.** After fixing a link, discard every tuned value and re-tune. Settings found on a broken link describe the breakage.

## Practice 4: a clear-on-read register gets exactly one reader

**What.** Find every register the datasheet says is cleared by reading. Read each in one function. Everything else, diagnostics included, serves a cached copy and says so.

**Why.**

- **(h)** "The interrupt bus IRQ is set back to low whenever the interrupt register is read out" (p34). The datasheet does not say the read clears the INT bits themselves, and it says the noise interrupt persists while the noise stays above the threshold. What a second reader takes away is the edge: the pin has gone low before the detection path looks.
- **(h)** Register 0x03 also holds writable bits: the antenna divider in bits 7:6 and the disturber mask in bit 5; bits 3:0 are the read-only interrupt field (p19).
- **(p)** An earlier version of the logger read 0x03 in its stats handler and in a read-modify-write when applying configuration. A browser dashboard polling stats every four seconds took strikes away from the detection path; they were never recorded. The fix was a single reader plus a composed write (the other writable bits of 0x03 are known from configuration, so no read is needed).
- **(p)** One read of 0x03 survived that cleanup, in the antenna-calibration handler. It was found by searching for the register address, not by behaviour. Search, do not trust the rule: a later search found one more, in the register read-back that init prints at boot, still there in v3.5.0 and removed in v3.6.0. It ran once, before the main loop serviced any interrupt, so it could not compete with a poll, but it could clear an interrupt raised during init.

**How.** The diagnostic endpoint returns a synthesized 0x03 and a note field stating that it is synthesized.

## Practice 5: honour the settle time after the interrupt edge, and never poll blind

**What.** Timestamp the edge in the ISR. Service it from `loop()` only once it is older than the datasheet's settle time. If you add a missed-edge fallback, gate it on the pin being high across two polls at least the settle time apart.

**Why.**

- **(h)** "After the signal IRQ goes high the external unit should wait 2ms before reading the interrupt register" (p34).
- **(p)** A version that read immediately on the flag logged about 25 false strikes a minute, all without a distance, because it caught the chip mid-classification. A periodic read with no pin check does the same thing more slowly.

**How.**

```cpp
volatile uint32_t irqEdgeUs;
volatile bool irqFlag;
IRAM_ATTR void sensorISR() { irqEdgeUs = micros(); irqFlag = true; }   // stamp first, then flag

if (irqFlag) {
  uint32_t edge = irqEdgeUs;                          // read the stamp once, before the clock
  if (micros() - edge >= 2000) { irqFlag = false; serviceInterrupt(); }
  // else: come back next pass; no blocking delay
}
```

**(i)** The draft of this note compared milliseconds (`millis() - edge >= 2`). That test passes as soon as the millisecond counter has ticked twice, which can be little more than 1 ms after the edge, so the form above compares microseconds. **(b)** `micros()` is `IRAM_ATTR` on this core (`cores/esp8266/core_esp8266_wiring.cpp:180`), so it may be called from the ISR. A second edge cannot arrive between reading the stamp and clearing the flag: the pin stays high until the register is read (p34). The fragment was not compiled or run for this note.

## Practice 6: run command sequences to their documented end state, in their documented order

**What.** Where the datasheet gives a sequence, implement all of it and check the state it leaves. Where one calibration depends on another, order them and re-run the dependent one whenever its input changes.

**Why.**

- **(h)** The statistics of the distance estimate are cleared "by just toggling the bit REG0x02[6] (high-low-high)" (p35); the bit's default is 1 (p19), so register 0x02 reads `0xC2` after reset. The datasheet does not say what the chip does while the bit is left low. **(p)** The firmware did high, low. **(f)** The device's register 0x02 read `0x82`, bit 6 clear, and no strike had ever carried a distance. After the change it read `0xC2` and strikes carried distances (distance code 1, which the datasheet defines as "storm is overhead" and not as 1 km (p34), during the flood in Practice 3; 20 km for one later event).
- **(h)** "It is recommended to first trim the receiver antenna before the calibration of both oscillators is done", because the calibration's precision depends on the antenna's resonance (p36): a recommendation, not a requirement. `CALIB_RCO` is direct command 0x3D (p23). Registers 0x3A and 0x3B carry done (bit 7) and not-successful (bit 6) for the two oscillators (p18, p20).
- **(h)** The step that follows the command with a display bit set for 2 ms and cleared again is given only for a chip that "is set in power-down mode", and the datasheet contradicts itself about which bit: the sentence names the TRCO, the bit it gives is REG0x08[6], and the register table makes bit 6 `DISP_SRCO` and bit 5 `DISP_TRCO` (p19, p36). Both revisions read the same. The logger pulses bit 5, `DISP_TRCO`, the oscillator the sentence names, and does so without having been in power-down **(p)**; whether the pulse has any effect there is not known. **(p)** The firmware issued `CALIB_RCO` straight after reset, before applying the stored capacitor, never re-ran it after the antenna calibration endpoint changed the capacitor, and printed 0x3A/0x3B without testing them.
- **(f)** After reordering, both oscillators report done and not failed. Whether they did before is unknown; nobody had looked.
- **(i)** A half-run sequence does not fail. It leaves the part in a legal state that means something else.

**How.** One function per sequence, used everywhere the sequence is needed; the calibration function returns the done and not-successful bits of both oscillators and the caller reports them.

## Practice 7: mask reserved bits when assembling multi-register values

**(h)** The AS3935 energy value is registers 0x04, 0x05 and bits 4:0 of 0x06 (p19, p32). **(p)** The firmware shifted all eight bits of 0x06 into the result. Not observed to matter in the field **(f)**: no logged strike had the upper bits set. It is here because it is the same class of error as Practice 6, taking the easy reading of a register map.

## Practice 8: keep a shadow of configuration registers; do not clock the bus for every dashboard poll

**What.** Refresh a RAM copy of the configuration registers whenever firmware writes the chip, and serve that copy to the web API. Keep one explicitly "live" diagnostic endpoint for hardware fault-finding.

**Why.**

- **(h)** The sensor's antenna resonates at 500 kHz (p35). The datasheet's warning is about the SPI clock frequency only: it should not equal 500 kHz (p20, p36). Application note AN04 (section 1.2) goes further, no interface clocked at 500 kHz and no SPI lines crossing the antenna inputs. Neither says anything about data patterns.
- **(p)** The stats handler did five register reads per request, and the dashboard polls every four seconds.
- **(i)** At 1 Mbit/s an alternating bit pattern on the data line has a 500 kHz fundamental. Whether this produced disturbers on this board was **not measured**: the disturber rate fell from about 12.7 per second to 1 in a 60 s window across the review, but four link fixes and a gain change happened in between. The same arithmetic applies to this note's own clock choice in Practice 1: at 2 MHz, the datasheet's maximum, an alternating pattern would sit at 1 MHz. That was not tried on this board.

**How.** `regShadow[]`, a `refreshRegShadow()` called at the end of every function that writes the chip, and a rule that the clear-on-read register is never in the shadow list.

## Practice 9: an automatic mode must not be able to reach persisted configuration

**(p)** The logger has a sweep that rotates the sensor through six configurations. It wrote each step into the same RAM struct the EEPROM save uses, and never restored the user's values. Any later configuration POST or calibration then persisted whichever step was current. **(f)** The device was found running exactly the sweep's fifth entry rather than the documented baseline; how it got there cannot be shown after the fact, which is the point. Stash the user's configuration when an automatic mode starts, restore it when it stops, and stop the mode before anything that saves.

## Practice 10: read the log's shape before believing its contents

**What.** Before tuning a sensor from its log, tabulate each field: how many distinct values, the distribution over hour of day, agreement with any second sensor.

**Why.** Every signal that the lightning logger was not detecting lightning was in data the device already served **(f)**:

- A field that should vary never did: distance was "out of range" on every record.
- A second sensor never agreed: no strike coincided with a flash.
- The events kept a schedule: 86% fell in one hour, at the same minutes, on all but one of the days that logged anything. Weather does not do that; something on a timer does.
- A counter was 76 times over the project's own health threshold (about 760 disturbers a minute against a stated limit of 10).

None of these needs a bench. `curl` and a dozen lines of Python found them.

## The first storm after the fixes (f)

On 2026-12-22 a thunderstorm passed the device, which had run v3.5.0 (outdoor gain, 2/2/2) for 8.6 days without a reboot.

| Observation | Before the review | 2026-12-14 to 2026-12-22 |
|---|---|---|
| RF strikes carrying a distance | 0 of 500 | 36 of 36 |
| RF strikes outside the storm | not known (no storm record kept) | 1, logged 17 s after boot |
| RF strikes in the 02:00 hour | 430 of 500 | 0 in 8 nights |
| Disturbers | about 12.7 per second | about 1 per hour (203 in 8.6 days) |

The storm itself logged 35 strikes in 89 minutes, and the distance only ever fell: 34 km (1), 24 km (3), 17 km (1), 12 km (4), 8 km (26). The distance is the chip's estimate for the leading edge of the storm, not for each strike. The owner reported the storm passing; the strikes were not compared with a lightning network.

The co-located light sensor confirmed none of the 35. The largest change it saw was 4 ADC counts, over a night background of 3 counts with 1 count of flicker, and the firmware asked for a fixed 80. **(i)** A fixed threshold chosen in daylight is out of reach in the dark, so a second sensor that never agrees (Practice 10) can also mean that the second sensor cannot. v3.6.0 derives the threshold from the background; it has not yet seen a storm. Whether the sensor's view of the sky or its load resistor is the larger limit is open.

## Pre-flight checklist

- [ ] SPI mode, bit order and maximum clock copied from the datasheet into one `SPISettings`, used through `beginTransaction()` on every access. **(b, h)**
- [ ] Reset values read back at boot; every documented writable bit written both ways and read back, bit 0 included. **(f)**
- [ ] Link health (`responding`, mode in use, write test) in the device's status output. **(p)**
- [ ] Every clear-on-read register has one reader; found by searching for the address. **(h, p)**
- [ ] Interrupts serviced no earlier than the datasheet's settle time after the edge; no blind periodic read. **(h, p)**
- [ ] Each datasheet sequence implemented in full, ending in the documented state; dependent calibrations ordered and re-run when their input changes; done and not-successful bits checked. **(h)**
- [ ] Reserved bits masked. **(h)**
- [ ] After any link fix: all tuned settings discarded and re-tuned. **(f)**
- [ ] Automatic or sweep modes cannot write to the struct that gets persisted. **(p)**
- [ ] Log tabulated by field and by hour before any conclusion is drawn from it. **(f)**

## Common mistakes to avoid

- `SPI.begin()` with no `SPISettings`, on the grounds that reads come back right. **(b, f)**
- Recording a fault that appears at the same bit of several registers as a silicon quirk. **(p)**
- Testing a link with the values you happen to use. Even values hid a dead bit 0 for the life of the project. **(f)**
- A diagnostics endpoint that reads the interrupt register. **(p)**
- Reading the interrupt register as soon as the flag is set. **(p)**
- Stopping a toggle sequence one step early because the part still responds. **(f)**
- Calibrating a dependent oscillator before its reference is tuned. **(h)**
- Keeping tuned settings across a link fix. **(f)**
- Shipping several link fixes at once and then claiming which one helped. This note cannot, and says so. **(f)**
- Wrapping the antenna in foil to "shield" a calibration: the calibration measures the antenna's own oscillation, and nearby metal detunes it. **(i)** The datasheet says nothing about metal near the antenna; AN04 asks for no ground plane under it, to avoid eddy currents.

## What this note did not verify

- **What the datasheet does not say.** The (h) claims were checked against the datasheet text on 2026-12-14. Not in it: CPOL by name; that reading register 0x03 clears the interrupt bits; what CL_STAT left low does; a display-bit toggle outside the power-down case; anything about metal near the antenna. The before-and-after of the CL_STAT change is therefore (f) only, from a firmware that changed other things at the same time.
- **The probe's ability to choose a mode.** As deployed it cannot (Practice 2). The mode in use was right because it was set from the datasheet, not because the probe found it.
- **The code fragments.** They are excerpts and were not compiled for this note; the Practice 5 fragment differs from what the device runs.
- **The mechanism of the bit-0 loss.** No logic-analyser capture was taken. "Written values were shifted" is one reading of one calibration result, and the addressing argues against it (Practice 3).
- **Attribution.** Mode, CL_STAT, calibration order and the energy mask shipped together.
- **The nightly cluster.** It was absent for 8 nights after the change. The link fixes and the move to outdoor gain happened together, so which of them ended it is not known, nor is what caused it.
- **The storm record.** One storm, one site, no comparison with a lightning network.
- **Open observations (f).** Twice after an over-the-air update the device answered ping but not HTTP from about 65 to 190 s of uptime, then recovered without rebooting; cause unknown, and not shown to be new. One strike was logged 17 s after a boot, before the clock had synced, which may be an artefact of chip initialisation.
- **Other parts and other cores.** The (b) claims are for ESP8266 core 3.1.2 only. arduino-esp32's `SPIClass` was not read for this note.
- Several later changes (register shadow, adaptive noise floor, rate-limited logging) were deployed but not exercised by events before this was written.

## Sources

- ESP8266 Arduino core 3.1.2 (`framework-arduinoespressif8266 3.30102.0`): `libraries/SPI/SPI.cpp` (`begin()` `:65-87`, `beginTransaction()` `:142-147`, `endTransaction()` `:149-150`, `setDataMode()` `:152-182`), `libraries/SPI/SPI.h` (`SPI_MODE*` `:38-41`, default `SPISettings()` `:45`). Upstream: https://github.com/esp8266/Arduino/tree/3.1.2
- ams AS3935 Franklin Lightning Sensor IC datasheet [v1-04] 2016-Jan-13 (43 pages), as hosted by SparkFun: https://cdn.sparkfun.com/assets/learn_tutorials/9/2/1/AS3935_Datasheet_EN_v2.pdf . ScioSense version 1-05, 2026-08: https://www.sciosense.com/wp-content/uploads/2026/09/SC-003226-DS-1-AS3935-Lightning-Sensor-Datasheet.pdf . Pages used: 9, 18 to 23, 28, 31, 32, 34 to 36.
- ams application note AS3935-AN04, Hardware Design Guide, revision 1.2 (2013-06-17): https://www.sciosense.com/wp-content/uploads/2023/12/AS3935-Application-Note-Hardware-Design-Guide.pdf
- The lightning logger: firmware v3.3.0 (before), v3.4.0 (SPI mode, CL_STAT, calibration order, energy mask, sweep restore), v3.5.0 (register shadow and the rest), v3.6.0 (background-relative flash threshold, last stray read of 0x03 removed); device API captures of 2026-12-13, 2026-12-14 and 2026-12-22.
