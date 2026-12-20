# Changelog

All notable changes to the TCC Plotter. The app is `index.html`, with its libraries in `vendor/`.

Version numbering changes from build numbers (v67, v68) to `major.minor`; 1.10 follows v68.

## 1.12 (2026-12-20)

### Added
- **Network section: SLD / PSLD drawing.** Draw the single line diagram of a substation or power station on a snap-to-grid board: grid infeed, generator, busbar, transformer, cable / line, circuit breaker, relay, LV breaker (MCCB / ACB), fuse, switch / isolator, motor and load. Items join where their ends touch or with wires. Move, rotate, duplicate, box-select, pan and zoom (mouse, Ctrl + scroll, touch and pinch); keyboard shortcuts W, V, R, Del, Ctrl+D, Esc. Unconnected terminals show a red dot. **PSLD** view adds CTs, trip lines and relay boxes with ANSI functions (50/51, 50N/51N from the settings) and settings, LV trip-unit settings and transformer earthing; **SLD** view shows the power circuit only. Download as SVG or PNG.
- **Short-circuit study (IEC 60909-0 equivalent voltage source method)** that re-runs on every change: per busbar Ik" 3-phase maximum and minimum, ip (method B), X/R, Sk", 2-phase minimum and earth-fault Ik1 maximum and minimum, using positive, negative and zero-sequence networks (transformer vector groups, neutral resistors, cable Z0, grid Sk" min / max, generator and motor contributions, optional KT). Click a busbar to see the current through every breaker and fuse for a fault there, with the delta-star phase shift applied. Voltage factors are settings. Checked against the hand calculation of the 33/11 kV worked example: maximum fault levels and earth-fault levels agree to the amp.
- **SLD elements linked to TCC tabs.** A relay (phase and / or earth fault), LV breaker or fuse on the SLD can be linked to new or existing relays and devices on one or more tabs. Settings can be edited in the SLD panel, the relay table or the device card; copies on other tabs follow. Relay columns and device cards linked to the SLD have a button that shows them on the drawing.
- **Update TCC tabs from SLD**: fills linked tabs with system kV and substation, upstream device and Dyn flag (from the network topology), fault lines (3-phase max at the device, phase-phase min at the far end, earth-fault lines where relevant) and transformer / cable damage curves. Lines and curves it made are replaced on the next update; your own are kept.
- PDF report: the SLD / PSLD drawing and the fault-level table at the front (Include in PDF).
- Worked example `examples/TCC_example_33-11kV_substation.json` now includes its network, linked to the example's relays, breakers and fuse. An empty drawing offers to start from the same network.
- Help: new *SLD & short circuit* section.
- Worked example study: `examples/TCC_example_33-11kV_substation.json` (33/11 kV substation, 11 kV feeder, 1.6 MVA package substation, LV board and fuse; three tabs, 26 grading checks, all passing) and its report `examples/Example_33-11kV_Protection_Study_RevA.pdf`. No change to the app.

### Changed
- Project file schema 4 (adds `network`). Files from earlier versions open as before; 1.11 and older will refuse a schema-4 file instead of dropping the drawing.
- `sld.js` and `sld.css` are new app files, cached for offline use.

## 1.11 (2026-12-18)

Fixes from a full test of 1.10.1.

### Fixed
- **TMS or DMT delay of 0 was plotted and graded as 1 s.** A 0 s definite-time delay (instantaneous) now plots at 0 s. A blank TMS still means 1.
- **No input checks.** Values that cannot be right are now outlined red, explained on hover, and listed above the plot; the element is left off the plot and grading (or the value ignored) until fixed. Checks cover system and plot kV, pickups, TMS (above 0 for inverse curves), saturation (above 1), negative times, maximum current, fault current, breaker In / Ir / Isd / Ii / Ig, L band order, I clearing times and tolerances. Previously saturation of 1 stopped the relay tripping, below 1 gave a 0 s trip, and a negative kV produced a broken plot.
- **Maximum Current was graded as "does not operate".** A fault above a relay's Maximum Current (or a breaker's curve end) is now reported as "Fault current beyond downstream / upstream curve end", a warning, instead of "Downstream does not operate" or "no backup". Damage checks say "Beyond device curve end".
- **PDF legend covered the plot and lost curves.** On the PDF plot the legend now sits to the right of the plot, with the font sized so every curve fits.
- **PDF title block text ran into the SHT NO. / REV NO. boxes.** Title and subtitle are shrunk to fit, and shortened with "…" if still too long.
- **Overlapping labels.** Fault-line names at the same or nearby currents are stacked, operating-time labels are moved to the nearest free line on the same fault line, and a time that is the same on two fault lines at one current is printed once. Labels you have dragged keep their place.
- **Placeholder text on reports.** Blank Drawing Title, Subtitle, Sheet and Rev no longer show "DIAGRAM OC-1", "GRID-SUPPLIED THREE PHASE FAULT" or "1" on screen or in the PDF.

### Changed
- Export and PDF file names use the Job No., Project and date (`TCC_<job>_<project>_<date>.json`, `TCC_Report_..._<date>.pdf`); characters not allowed in file names are removed.
- Delete tab, New Project and a bad import no longer use browser pop-ups. Delete and New Project act at once and show a message with **Undo**.
- On phones, a floating **Plot** button jumps to the plot and back (**Settings**), and lands below the sticky header.

### Added
- **IDMT curve starts at** (Plot Configuration, per tab): 1.0 (default), 1.05, 1.1, 1.2 or 1.3 × pickup, for plotting and grading. IEC 60255-151 defines the curves from about 1.1 × setting.
- Help updated for all of the above; the CT ratio is noted as report-only.

## 1.10.1 (2026-12-18)

### Fixed
- **Install clash with other apps on `saungram.github.io`.** The manifest `id` was `./`, which browsers resolve against the site origin, so the app's identity was `https://saungram.github.io/` and installing it replaced any other installed app on the same site (and the other way round). The id is now `/TCCPlotter/`. If an earlier install replaced another app, uninstall it, then install each app again.

## 1.10 (2026-12-18)

### Added
- **Installable app (PWA).** Web app manifest, app icons (including maskable and Apple touch icons) and a service worker (`sw.js`). The app can be installed on Windows, macOS, Linux, Android, iPhone and iPad. A download button in the header installs it where the browser allows; on iPhone / iPad it opens the install steps.
- **Offline use.** Every file the app needs is cached on first visit. The page is fetched network-first (falls back to the cached copy after 4 s or when offline); libraries are cache-first. An *Offline* badge shows when there is no connection.
- **Update prompt.** When a new version is deployed, a message offers *Reload*; the project is autosaved before switching. Installed apps check for updates when brought back to the front.
- **Phone and tablet layout** (iOS and Android):
  - Compact sticky header with one row of touch-sized icons; save status shows as an icon.
  - 16 px form fields so iOS does not zoom on focus; 44 px buttons; safe-area padding for notched phones.
  - Relay table keeps the parameter column fixed while relay columns scroll sideways; fault and damage tables scroll sideways.
  - Plot height fits the screen; on narrow screens the plot uses tighter margins and smaller labels, and the title sits below the Plotly toolbar. Re-laid out on rotation.
  - Title block stacks on narrow screens; help opens full screen.
  - Export and PDF open the system share sheet on phones and tablets (save to Files, Drive, email); desktops download as before.
- App version shown next to the title and in the help.
- Help: new *Install, offline & mobile* section.
- `scripts/vendor.mjs` to verify or rebuild the bundled libraries.

### Changed
- **External resources pinned and bundled.** Plotly.js 2.27.0, jsPDF 2.5.1, jsPDF-AutoTable 3.5.31 and Font Awesome Free 6.4.0 (solid and regular only) are now served from `vendor/` instead of CDNs, with hashes in `vendor/vendor-lock.json`. Same versions as v68, so plots and reports are unchanged.
- The PDF plot image is always rendered at the desktop size, so a report made on a phone looks the same as one made on a computer.
- Export uses a file download (Blob) instead of a `data:` URL.
- Import file picker accepts `application/json` as well as `.json` (helps iOS Files).

## v68 (2026-12-17)

### Added
- **Fuses and LV breakers.** New "Fuses & LV Breakers" section on every plot tab.
  - Fuses from pasted minimum-melt and total-clearing points (one `current time` pair per line, pasted from Excel or a digitiser). Drawn as a shaded band. With only one curve, the band is estimated from a ± current tolerance and drawn dotted.
  - MCCB and ACB electronic trip units with L, S (optional I²t), I and G elements, each switchable, drawn as tolerance bands. Ground fault is a separate dashed band.
  - Fault-line readouts show the device's time band (fastest–slowest) at the fault current.
  - Duplicate, hide from plot, and "load example points" (illustrative shape only, not manufacturer data).
  - Fuse & breaker settings table in the PDF report.
- **Grading margin check** for relays, fuses and breakers.
  - Upstream Device link, "Dyn transformer to upstream" flag and per-device margin override on every relay, fuse and breaker.
  - Fault lines gain a fault type (3-phase, phase-phase, phase-earth) and a location; grading walks up the chain from the faulted device.
  - Margin = upstream fastest time (relay curve / fuse minimum melt / breaker band lower edge) minus downstream slowest time (relay curve / fuse total clearing / breaker band upper edge), at the fault current and as the minimum over the range from downstream pickup to the fault current.
  - Required margin: target CTI (default 0.3 s) when the upstream device is a relay; band margin (default 0 s) when it is a fuse or breaker, since the bands already include tolerance.
  - Dyn phase-shift of fault current between transformer sides (phase-earth ×0.577, phase-phase ×1.155), followed through multiple transformers. Breaker G elements count for phase-earth faults.
  - Results table on screen and in the PDF, colour-coded by status.
- **Damage curves**: transformer through-fault (IEEE C57.109, categories I–IV, frequent-fault mechanical portion, device-side shift) and cable adiabatic I²t (k·S·n)², with a "Protected by" check.
- **Autosave** to browser storage with restore on reopen, and a save status indicator.
- **New Project** button.
- **In-app help** (header ? button, F1, or the ? next to each section): quick start, every section, grading method, assumptions and defaults, keyboard shortcuts.

### Changed
- One central `project` data object with stable ids for tabs, relays, devices, faults and damage curves. The DOM is rendered from it.
- Undo/redo covers every project change (relays, devices, faults, grading, damage curves, plot settings, tabs, markers, title block) with Ctrl+Z / Ctrl+Y. Pan/zoom is not an undo step.
- Export format is now `{ app, schema: 3, project }`.
- Copy/Paste tab now copies relays, fuses and breakers together and keeps upstream links within the pasted set.
- Theme choice is remembered.

### Compatibility
- Imports v67 exports, files from the v68 preview builds (data-autosave, fuses-breakers and grading), and schema 2 files. Moved and deleted fault-marker labels carry over.
- Files saved by v68 cannot be opened in v67.

### Defaults that are engineering guesses (check against your own practice)
- Target CTI 0.3 s; band margin 0 s.
- Breaker tolerances ±10 % pickup (S/I/G), ±20 % time (L/S/G); L no-trip / trip band 1.05–1.20 × Ir; I clearing 0.01–0.05 s (ACB 0.06 s); S I²t reference 10 × Ir.
- Fuse single-curve band ±10 % current.

## v67 (commit "Version 0.1")

- Relays: IEC SI/VI/EI/LTI, IEEE MI/VI/EI and definite time, two DMT high-set stages, saturation, minimum trip time, maximum current cut-off. Settings in primary amps.
- Up to three kV reference axes, fault lines with time readouts (movable and deletable labels), manual ranges.
- Multiple plot tabs with copy/paste, master configuration, per-tab undo/redo.
- JSON export/import, A4 landscape PDF report with title block, dark/light theme.
