# TCC Plotter

A browser-based time-current curve (TCC) plotter for protection coordination of **relays, fuses and LV circuit breakers**, with a grading margin check and transformer / cable damage curves.

It is a static web app with no build step and no server code. It can be **installed** on Windows, macOS, Linux, Android, iPhone and iPad, and works **offline**.

![Version](https://img.shields.io/badge/version-1.12-8cc63f)

**Open the app:** https://saungram.github.io/TCCPlotter/ (GitHub Pages, served from `main`).

## Features

- **SLD / PSLD drawing**: draw the single line diagram of a substation or power station (grid, generators, busbars, transformers, cables, circuit breakers, relays, LV breakers, fuses, switches, motors, loads). PSLD view shows relays, CTs, ANSI functions and settings. Export as SVG / PNG or in the PDF report.
- **Short-circuit study** (IEC 60909-0 method) that updates as you draw: Ik" 3-phase max / min, ip, X/R, Sk", 2-phase min and earth-fault Ik1 at every busbar, plus the current through each breaker and fuse (delta-star phase shift included).
- **SLD linked to the TCC tabs**: relays, LV breakers and fuses on the drawing are the same objects as on the tabs, so they can be edited from either place. One button fills the tabs' voltages, upstream links, Dyn flags, fault lines and damage curves from the drawing and the study.
- **Relays**: IEC 60255 (SI, VI, EI, LTI), IEEE C37.112 (MI, VI, EI) and definite time, two DMT high-set stages, saturation, minimum trip time and maximum current. Inverse curves can start at 1.0 to 1.3 × pickup.
- **Fuses**: minimum melt and total clearing curves from pasted points, drawn as a band.
- **MCCB / ACB trip units**: L, S (I²t option), I and G elements with pickup and time tolerances, drawn as bands.
- **Multiple voltage levels**: up to three kV current axes on one plot; every device is referred to the plot voltage by kV ratio.
- **Fault lines** with operating-time readouts (single time for relays, min–max band for fuses and breakers).
- **Grading margin check**: link each device to its upstream device; margins are checked at each fault line and across the range below it. Dyn transformer phase shift is handled for phase-earth and phase-phase faults.
- **Damage curves**: transformer (IEEE C57.109) and cable (adiabatic I²t), with a check against the protecting device.
- **Multiple plot tabs**, copy/paste between tabs, shared plot configuration.
- **Autosave** in the browser, **undo/redo** for every change, JSON export/import.
- **PDF report** (A4 landscape) with title block: settings tables, plots and grading tables for every tab.
- **Input checks**: impossible settings are outlined red and listed above the plot, and are left out of the plot and grading until fixed.
- **In-app help**: press `F1` or the `?` button.
- **Installable and offline** (Progressive Web App): install from the browser and use it with no network connection.
- **Phone and tablet layout** for iOS and Android: touch-sized controls, no zoom-on-focus, sideways-scrolling tables, a plot sized to the screen, a button to jump to the plot and back, and Export / PDF through the share sheet.

## Getting started

1. Open the app link above (or `index.html` from a copy of this repository).
2. Fill in General Information (feeds the title block).
3. Set **Primary Plot kV** under Plot Configuration, plus Secondary/Tertiary kV if you need more current axes.
4. Add relays in the Relay Settings table and fuses or breakers under Fuses & LV Breakers. Enter currents in amps at each device's own system voltage.
5. Add fault lines, then pick an **Upstream Device** for each device to see the grading table. Or draw the network in the **Network: SLD / PSLD** section, link its relays, breakers and fuses to the tabs and press **Update TCC tabs from SLD**.
6. Export the project (`.json`) to keep a file copy, and print a PDF report.

## Install and use offline

| Device | How to install |
|---|---|
| Windows / macOS / Linux (Chrome, Edge) | Download button in the app header, or the install icon in the address bar |
| Android (Chrome, Edge, Samsung Internet) | Download button in the header, or browser menu → *Install app* / *Add to Home screen* |
| iPhone / iPad (Safari) | Share → *Add to Home Screen* |
| macOS Safari 17+ | File → *Add to Dock* |

- After the first visit, everything the app needs is stored on the device by a service worker (`sw.js`), so it opens and works with no connection, including PDF reports.
- Install and offline need the app to be served over **https** (or `localhost`). Opening `index.html` straight from disk still works, but without install or offline caching. To try it locally: `python -m http.server` in the repository folder, then open http://localhost:8000.
- When a new version is published, the app shows *A new version is ready* with a **Reload** button. The project is autosaved first.
- Each app on `saungram.github.io` needs its own manifest `id` (this one is `/TCCPlotter/`). A relative id such as `./` resolves to the site root, so two apps using it count as the same app and installing one replaces the other.
- The installed app has its own autosave, separate from the browser tab. Use Export / Import to move a project between them.

## Third-party libraries (pinned)

All libraries are bundled in `vendor/` at fixed versions. Nothing is loaded from a CDN.

| Library | Version | Licence |
|---|---|---|
| Plotly.js (`plotly.js-dist-min`) | 2.27.0 | MIT |
| jsPDF | 2.5.1 | MIT |
| jsPDF-AutoTable | 3.5.31 | MIT |
| Font Awesome Free (solid + regular) | 6.4.0 | Icons CC BY 4.0, fonts SIL OFL 1.1, code MIT |

`vendor/vendor-lock.json` records the npm integrity hash of each package and a SHA-384 hash of each bundled file. With Node 18+:

```sh
node scripts/vendor.mjs            # check vendor/ against the lock file
node scripts/vendor.mjs --update   # re-download the pinned versions and rewrite the lock file
```

To change a version: edit `scripts/vendor.mjs`, run `--update`, then update the paths in `index.html` and the `VENDOR` list in `sw.js`.

## Releasing a new version

Bump `APP_VERSION` in **both** `index.html` and `sw.js`. The new service-worker cache name is what makes installed copies pick up the update.

## Saving and file formats

- Work is autosaved to the browser's local storage and restored when the file is reopened in the same browser. Clearing browser data removes it, so export anything you want to keep.
- Export writes `{ "app": "tcc-plotter", "schema": 3, "project": { ... } }` to `TCC_<job>_<project>_<date>.json`.
- Import also accepts v67 exports and files from the v68 preview builds; they are converted on load. `examples/grading_example_v67-format.json` is a v67-style file with grading data you can import to try the grading check.

## Examples

| File | What it is |
|---|---|
| `examples/TCC_example_33-11kV_substation.json` | Worked example: a 33/11 kV, 20 MVA primary substation, an 11 kV feeder to a 1.6 MVA package substation, its LV board and a 63 A fuse circuit. Three tabs (LV and 11 kV feeder, 11 kV and 33 kV phase, 11 kV earth fault) with fault lines, upstream links, Dyn flags and damage curves set, so every grading check runs on import. All 26 checks pass. |
| `examples/Example_33-11kV_Protection_Study_RevA.pdf` | The full study report for that example: SLD, protection SLD, fault levels, settings schedule with reasons, coordination curves, margin and damage checks, and recommendations. |
| `examples/grading_example_v67-format.json` | A v67-style file with grading data, to try importing an old file. |

The example network, settings, fuse curve and trip-unit curves are invented for illustration. They are not manufacturer data and must not be used on a real installation.

## Grading method (summary)

| Device | Downstream time used | Upstream time used |
|---|---|---|
| Relay | curve time | curve time |
| Fuse | total clearing | minimum melt |
| Breaker | band upper edge | band lower edge |

Required margin is the target CTI (default 0.3 s) when the upstream device is a relay, and the band margin (default 0 s, bands must not overlap) when it is a fuse or breaker. Each device can override this. The check assumes a radial path with the same fault current through every device, referred between voltages by kV ratio. See the in-app help for the full method and defaults.

## Disclaimer

Default tolerances, CTI and band margins are engineering guesses, and the example fuse points are illustrative only. Use manufacturer data, check the results, and have them reviewed by a competent protection engineer.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
