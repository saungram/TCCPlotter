# TCC Plotter

A browser-based time-current curve (TCC) plotter for protection coordination of **relays, fuses and LV circuit breakers**, with a grading margin check and transformer / cable damage curves.

It is a single HTML file with no build step and no server. Open `index.html` in a modern browser (Chrome, Edge or Firefox) and start working.

![Version](https://img.shields.io/badge/version-v68-8cc63f)

## Features

- **Relays**: IEC 60255 (SI, VI, EI, LTI), IEEE C37.112 (MI, VI, EI) and definite time, two DMT high-set stages, saturation, minimum trip time and maximum current.
- **Fuses**: minimum melt and total clearing curves from pasted points, drawn as a band.
- **MCCB / ACB trip units**: L, S (I²t option), I and G elements with pickup and time tolerances, drawn as bands.
- **Multiple voltage levels**: up to three kV current axes on one plot; every device is referred to the plot voltage by kV ratio.
- **Fault lines** with operating-time readouts (single time for relays, min–max band for fuses and breakers).
- **Grading margin check**: link each device to its upstream device; margins are checked at each fault line and across the range below it. Dyn transformer phase shift is handled for phase-earth and phase-phase faults.
- **Damage curves**: transformer (IEEE C57.109) and cable (adiabatic I²t), with a check against the protecting device.
- **Multiple plot tabs**, copy/paste between tabs, shared plot configuration.
- **Autosave** in the browser, **undo/redo** for every change, JSON export/import.
- **PDF report** (A4 landscape) with title block: settings tables, plots and grading tables for every tab.
- **In-app help**: press `F1` or the `?` button.

## Getting started

1. Open `index.html`.
2. Fill in General Information (feeds the title block).
3. Set **Primary Plot kV** under Plot Configuration, plus Secondary/Tertiary kV if you need more current axes.
4. Add relays in the Relay Settings table and fuses or breakers under Fuses & LV Breakers. Enter currents in amps at each device's own system voltage.
5. Add fault lines, then pick an **Upstream Device** for each device to see the grading table.
6. Export the project (`.json`) to keep a file copy, and print a PDF report.

The app loads Plotly, jsPDF, jsPDF-AutoTable and Font Awesome from public CDNs, so it needs internet access when opened.

## Saving and file formats

- Work is autosaved to the browser's local storage and restored when the file is reopened in the same browser. Clearing browser data removes it, so export anything you want to keep.
- Export writes `{ "app": "tcc-plotter", "schema": 3, "project": { ... } }`.
- Import also accepts v67 exports and files from the v68 preview builds; they are converted on load. `examples/grading_example_v67-format.json` is a v67-style file with grading data you can import to try the grading check.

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
