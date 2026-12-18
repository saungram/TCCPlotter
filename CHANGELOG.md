# Changelog

All notable changes to the TCC Plotter. The app is `index.html`, with its libraries in `vendor/`.

Version numbering changes from build numbers (v67, v68) to `major.minor`; 1.10 follows v68.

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
