# ESP32-P4 Technical Reference Manual, read against the bring-up guide (2026-11-27)

The ESP32-P4 Technical Reference Manual was searched for what it says on each topic of [ESP32-P4 bring-up practices](../reports/ESP32-P4%20bring-up%20practices.md). The manual is Espressif's and is not in this repository.

## Method and limits

- **Document.** ESP32-P4 Technical Reference Manual, Version 1.0, 3764 pages, PDF created 2026-11-16. Tagged (t) below.
- **How it was read.** Text extracted with `pdftotext -layout`. Read in full: Chapter 13 (Chip Boot Control), Chapter 56 (USB Serial/JTAG Controller) up to its register list, section 16.4.2.9 (Output Regulator Control), Table 11.14-1 (HP IO MUX pin functions) with its notes, section 12.1 (reset types and sources). Read in part: the openings of Chapters 54, 55 and 59, the eFuse field descriptions for USB and JTAG, the JTAG table in Chapter 2. Everything else was reached only by keyword search, so "the manual does not say" below means "the search found nothing".
- **Figures were not read.** The boot-flow and regulator-control figures are images; only their captions came through.
- **Revision scope.** The manual does not state one chip revision for the whole document. Chapter 47 (SPI) carries a note that it "applies only to ESP32-P4 chip revision v1.3"; the revision history says the system-register and H.264 chapters were "updated throughout for the latest chip revision". The clock chapter gives `CPU_CLK` as 400 MHz from a 400 MHz `CPLL_CLK`, which matches v3 silicon (guide, Practice 1).
- **Measured (m)** means one WT9932P4-TINY, chip revision v3.2, on 2026-11-27.

## Summary

| Guide topic | What the manual adds | Effect on the guide |
|---|---|---|
| 1. Chip revision | Nothing on v1.x versus v3.x differences, toolchains or image checks | None. The source reading stands |
| 2. USB ports | The RTS/DTR table that resets the chip; the eFuse that maps the two full-speed PHYs; a register by which an application can reboot into the ROM downloader; USB Serial/JTAG stops in deep sleep and needs a send timeout | Added to Practice 2 |
| 3. Console | GPIO37 is `UART0_TXD` by IO MUX default and drives high after reset, whatever console the application chooses | Added to Practice 3 |
| 4. Straps | The full boot-mode table (one of the "both low" combinations is a real mode); straps are sampled at Chip Reset; the latched value is readable | Practice 4 corrected and extended |
| 5. LDO | 3.3 V is a bypass mode, not a regulated setting; a current-limit sequence for power-up; channels 2 to 4 are software-controlled only; the two worked examples are the guide's two | Added to Practice 5 |
| 6. Pin tables | Pin functions agree with the `soc` headers the guide used; reset state of every pin | Confirms; reset states added |

## Practice 1: chip revision

The manual has no account of the revision split. The only explicit revision statement found is the SPI chapter's note quoted above, which means some chapters describe older silicon than a board bought today carries. Treat a register description as possibly revision-specific until checked against the `soc` headers of the IDF release in use (i).

## Practice 2: USB

**The RTS/DTR table (t, Table 56.3-2).** The USB Serial/JTAG controller acts on the two control lines of its CDC port in hardware:

| RTS | DTR | Action |
|---|---|---|
| 0 | 0 | Clear download mode flag |
| 0 | 1 | Set download mode flag |
| 1 | 0 | Reset the chip |
| 1 | 1 | No action |

"If the download mode flag is set when ESP32-P4 is reset, ESP32-P4 will reboot into download mode." This is how esptool flashes through this port with no buttons, and it is also a trap for any host program: a terminal or script that leaves RTS asserted while DTR is clear resets the chip.

That is what was measured here (m). pyserial on macOS, told to open the port with both lines false, clears DTR and then RTS, passing through RTS=1, DTR=0: the board restarted on every open (uptime back to zero, IDF reset reason 11, "USB peripheral"). Opened with the defaults, both lines asserted, the state is 1, 1, "no action", and the uptime counter ran on across three opens. The manual gives the safe orders (t, Tables 56.4-1 and 56.4-2) and notes that "most operating systems only allow setting or resetting DTR and RTS separately" and that the Windows CDC driver does not send DTR until RTS is set.

Firmware can switch the behaviour off: setting `USB_SERIAL_JTAG_USB_UART_CHIP_RST_DIS` stops the hardware acting on the lines, "allowing software to interpret these signals freely" (t, 56.3.2). eFuses can disable it permanently (t).

**The reset is not a power-on reset (t, Table 12.1-1).** "USB (UART) reset", code `0x17`, is an HP Core Reset: the HP CPUs and peripherals restart, the low-power always-on domain does not.

**Which PHY carries which function (t, 55.4.1 and the `EFUSE_USB_PHY_SEL` description).** The chip has two full-speed transceivers, on GPIO24/25 and GPIO26/27. With the eFuse at 0, the default, GPIO24/25 is USB Serial/JTAG and GPIO26/27 is the full-speed OTG controller; at 1 they are exchanged. Two more eFuses swap D+ and D- within each pair. The guide's statement of the default mapping agrees.

**An application can reboot into the ROM downloader (t, 13.2.2 and 22.2.2.3).** With `EFUSE_DIS_FORCE_DOWNLOAD` at 0, the default, software sets `LP_SYSTEM_FORCE_DOWNLOAD_BOOT` and triggers a CPU reset to switch from flash boot to download mode. This is the mechanism a firmware that owns the high-speed port would need in order to offer flashing on that port; the worked board's factory firmware does not offer it ([firmware reading](wt9932p4_tiny_factory_firmware.md)).

**Joint Download Boot (t, Table 13.2-2).** The download mode entered with BOOT covers four transports at once: USB Serial/JTAG, UART0, SPI slave and USB 2.0 OTG.

**Two operating notes (t, 56.4).**

- With no host attached, or the port not open, "the packets that are flushed to the host will never be picked up and the send buffer will never be empty. It is important to detect these situations and implement timeout." The IDF driver has such a timeout; hand-written register code needs its own (i).
- The controller depends on the PLL for its 48 MHz clock and is "entirely powered down in Deep-sleep mode": the port disappears from the host, and the manual suggests an external JTAG probe and serial adapter for debugging sleep.

**High-speed port (t, Chapter 54).** High-speed and full-speed as host or device; low-speed as host only. Nothing on download behaviour beyond the boot chapter.

## Practice 3: console

**GPIO37 drives high after reset (t, Table 11.14-1).** IO MUX function 0 of GPIO37 is `UART0_TXD` and of GPIO38 `UART0_RXD`. GPIO37's reset state is the table's code 5: "input disabled. Output is controlled by the peripheral of Function 0, and the default output is 1". GPIO38's is code 0, input disabled and high impedance.

So GPIO37 is an output from the moment the chip leaves reset until firmware reconfigures it, and the ROM prints on it by default. Choosing USB Serial/JTAG as the console in the application does not change that first period (i). A part on the header that drives GPIO37, or that cannot tolerate a high level and a burst of serial data at power-up, is in conflict with the chip. The boot chapter's footnote, by contrast, calls GPIO37 and GPIO38 "floating by default and ... in a high-impedance state at reset"; the two statements fit if the pin is high impedance while reset is held and becomes an output on release (i, not measured).

**ROM printing (t, 13.2.3).** By default the ROM prints to UART0 and to USB Serial/JTAG. `EFUSE_UART_PRINT_CONTROL` with GPIO36 controls the UART0 side (values 1 and 2 make GPIO36 the switch); `EFUSE_DIS_USB_SERIAL_JTAG_ROM_PRINT` controls the USB side. Agrees with the datasheet reading in the guide.

## Practice 4: straps

**The boot-mode table (t, Table 13.2-2).** This is finer than the esptool page the guide quoted:

| Boot mode | GPIO35 | GPIO36 | GPIO37 | GPIO38 |
|---|---|---|---|---|
| SPI Boot (default) | 1 | x | x | x |
| Joint Download Boot | 0 | 1 | x | x |
| SPI Download Boot | 0 | 0 | 0 | 1 |
| Invalid | 0 | 0 | 1 | x |
| Invalid | 0 | 0 | 0 | 0 |

The guide said, after the esptool documentation, that GPIO35 low with GPIO36 low is invalid. More exactly: with both low, GPIO37 low and GPIO38 high selects a third mode, SPI Download Boot, and the other combinations are invalid. The manual adds that "GPIO37 and GPIO38 need to be reserved only when using SPI Download Boot mode", and, above the table, "Only documented patterns should be used."

The practical rule is unchanged: keep GPIO36 from being held low, because a BOOT press then gives either an invalid pattern or a download mode that the usual tools do not speak (i).

**When straps are read (t, 13.1).** "During Chip Reset ... hardware samples and stores the voltage level of strapping pins ... and holds these bits until the chip is powered down." Chip Reset is the reset of the whole chip; its listed sources are power-up and the brown-out detector (t, 12.1). A USB-triggered reset, a watchdog reset and a software restart are smaller resets (t, Table 12.1-1), so on this reading they do not re-read the pins (i). That is consistent with the download-mode *flag* existing at all: a reset through the USB port could not otherwise choose the boot mode. Whether the RESET button, which pulls `CHIP_PU`, counts as Chip Reset is what the BOOT-and-RESET procedure relies on; the manual's list does not name `CHIP_PU` and this was not tested separately.

**Reading the latch (t, `GPIO_STRAP_REG`).** The field `GPIO_STRAPPING` holds the latched value: bit 0 GPIO38, bit 1 GPIO37, bit 2 GPIO36, bit 3 GPIO35, bit 4 GPIO34. This is the number the ROM prints as `boot:0x…`.

**Defaults (t, Table 13.2-1).** GPIO35 pull-up; GPIO34, 36, 37, 38 floating. Same as the datasheet.

**JTAG source (t, Table 13.2-4 and Table 2.11-1).** GPIO34 chooses between the USB Serial/JTAG controller (high) and the JTAG pins (low) only when `EFUSE_JTAG_SEL_ENABLE` is 1 and neither JTAG path is disabled by eFuse. With that eFuse at 0, the default, JTAG comes from the USB controller and GPIO34 is ignored.

**Two inconsistencies inside the manual.**

- The eFuse chapter's description of `EFUSE_JTAG_SEL_ENABLE` says the selection is "through strapping GPIO25". Chapters 2 and 13 both say GPIO34, as does the datasheet. GPIO25 is USB D+; read it as a slip.
- Table 11.14-1 gives GPIO35's reset state as code 0, high impedance with no pull, while Table 13.2-1 and the datasheet give it a pull-up. On the worked board GPIO35 reads high against the internal pull-down (m), so there is an external pull-up and the question does not arise there.

## Practice 5: on-chip regulators

**Names (t, 16.4.2.9).** VO1 `VDDO_FLASH`, VO2 `VDDO_PSRAM`, VO3 `VDDO_3`, VO4 `VDDO_4`, fed from `VDD_LDO`, "typically 3.3 V".

**3.3 V is bypass, not regulation.** Each regulator has an LDO mode, 0.5 V to 2.7 V, and a bypass mode that "outputs the voltage of VDD_LDO". A channel asked for 3.3 V is therefore a switch to the input rail: its output follows that rail, with no regulation (i). In LDO mode the output is a reference (0.5 to 1.6 V) times a multiplier (1.0 to 2.75 in steps of 0.25).

**Only software switches channels 2 to 4.** "Only the flash voltage regulator (VO1) supports power control by the PMU state machine, the other regulators only support power control by software." VO3 and VO4 are off until firmware enables them, which is the guide's point that the pins they feed are dead until then.

**Power-up sequence.** Enable over-current protection before switching a regulator on, "to prevent excessive transient current that may damage the capacitor", then disable it once the output capacitor has charged; a two-stage counter times both steps. The IDF's LDO driver is the place this belongs; code that writes the PMU registers directly must do it itself (i).

**The manual's two examples are the guide's two uses.** "VO3 powering MIPI D-PHY (2.5 V, LDO mode)": "On the board, the VO3 pin is connected to VDD_MIPI_DPHY that requires 2.5 V". And "VO4 powering VDD_IO_5 (SD card voltage switching)": "In reference designs, VO4 may be connected to VDD_IO_5 to supply some GPIO/SDIO pins", 3.3 V by bypass, 1.8 V by LDO mode. Channel 3 at 2500 mV is what the worked board's factory firmware requests.

**What the manual does not give.** No output current limit for any regulator was found; the 50 mA figure in the guide is the datasheet's. The example describes VO4 as supplying *pins*, not a card.

## Practice 6: pin functions and reset states

**Functions (t, Table 11.14-1).** GPIO2 `MTCK`, GPIO3 `MTDI`, GPIO4 `MTMS`, GPIO5 `MTDO`; GPIO37 `UART0_TXD`, GPIO38 `UART0_RXD`; GPIO39 to GPIO42 SD data 0 to 3, GPIO43 SD clock, GPIO44 SD command, GPIO45 to GPIO48 SD data 4 to 7. All as in the `soc` headers, so the [corrected pinout](../reports/WT9932P4-TINY%20pinout.md) stands and the vendor manual's JTAG and SD names remain wrong.

**Reset states (t, same table).**

| Pins | State after reset |
|---|---|
| GPIO2 (`MTCK`) | Input enabled with pull-up, unless `EFUSE_DIS_PAD_JTAG` is set |
| GPIO3, GPIO4 (`MTDI`, `MTMS`) | Input enabled, high impedance |
| GPIO25 (USB D+) | Input disabled, USB pull-up enabled |
| GPIO37 (`UART0_TXD`) | Output, high |
| Every other GPIO | Input disabled, high impedance |

Default drive strength is about 20 mA, about 40 mA on GPIO24 and GPIO25. On the USB pins the pull-up is on if either the pin's own pull-up setting or the USB controller's is 1.

**Two rules from the same section.** "In HP IO MUX, unused pins must be configured to GPIO function." And: pull high-impedance pins high or low, in hardware or in software, "to avoid unnecessary power consumption".

**SD host (t, Chapter 59).** Two card slots that "cannot function at the same time"; SD 3.0 and 3.01 up to DDR50; 1, 4 and 8 data lines.

## Not found in the manual

- The bootloader flash offset (`0x2000`); it is in the IDF and esptool.
- Any statement about a board-level console or USB-UART bridge.
- PSRAM configuration guidance at the level the guide uses.

## Sources

- Espressif, ESP32-P4 Technical Reference Manual, Version 1.0 (PDF dated 2026-11-16; not redistributed here). Sections and tables as cited.
- Measurements on one WT9932P4-TINY, 2026-11-27: [`wt9932p4_tiny_manual_validation.md`](wt9932p4_tiny_manual_validation.md).
