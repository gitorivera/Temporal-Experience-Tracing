# Temporal Experience Tracing (TET)

🇬🇧 English · [🇪🇸 Español](README.es.md)

Two offline-capable Progressive Web Apps (PWA) for **Temporal Experience Tracing**, plus the researcher's app on the recording PC, built for a doctoral research project at the Universidad Tecnológica de Pereira (UTP, Colombia).

The study compares children's engagement while playing a gamified cognitive-rehabilitation game in **mixed reality (Meta Quest)** versus on a **tablet**. Engagement is measured in two ways:

- **EEG** (OpenBCI Cyton, game events over Lab Streaming Layer, LSL).
- **TET** (adapted from Jachs et al., 2022): after playing, the child watches the recording of their own game on a tablet and traces how they felt at every moment, one dimension at a time.

The tracing tools run on an **Android tablet with no internet connection** and produce CSV/JSON files that can be aligned with the EEG through LSL timestamps. There are two of them:

- **TET-Kid** (`src/kid/`): the child watches the recording of their own game and traces while watching it.
- **TET** (`src/tet/`): no video — the whole session sits on a single time axis and the curve is drawn in one go. The session is not typed in: the tablet reads a **configuration file** (JSON) written by `tet-lab`.

**tet-lab** ([`tet-lab/`](tet-lab/)) is the third piece: a local page served by Python on the recording PC. It keeps the participants, runs the LSL recording with LabRecorderCLI, pulls the axis markers out of the XDF (or the game's NDJSON), writes the configuration file for the TET tablet, brings the video over from the headset or the tablet, and checks the capture when it is done.

> **Live apps:** [TET-Kid](https://gitorivera.github.io/tet-app/kid/) and [TET](https://gitorivera.github.io/tet-app/tet/) (compiled builds only, published from the separate public repository [`gitorivera/tet-app`](https://github.com/gitorivera/tet-app)).

## Features

### TET-Kid (with video)

- Researcher setup screen: participant code, condition, dimensions (name, question, labels, trace or slider mode), game video and events CSV.
- Child-facing tracing screen: large controls, 10 Hz recording, timeline with the game's key events, practice round with a built-in demo recording.
- **Piecewise video ↔ LSL synchronization** using several white flashes the game draws and marks with LSL markers; automatic flash detection in the video plus a review table.
- **Tracing window**: the child only sees and traces from the first sync flash to the last one (virtual crop, the video file is untouched).
- Exports: three CSV files plus one JSON per session, ZIP of saved sessions, sharing from the tablet.
- Sessions saved in IndexedDB; works fully offline once installed.
- Helper script that converts an LSL `.xdf` recording into the events CSV the app reads.

### TET (whole session, no video)

- The session arrives in a configuration file: participant, session length, axis markers, dimensions, practice and the LSL times, with the file's own validation messages.
- A single time axis with the markers the child recognizes; the curve is traced in one go, with the same 10 Hz recording, practice round and exports as TET-Kid.
- The LSL times come from LabRecorder, not from flashes, so no video or synchronization is needed.
- Both apps share `src/core/` and the same IndexedDB database, so the saved sessions of either one show up in the other.

### tet-lab (researcher's app on the recording PC)

- Participants with their BIDS number, condition, order and awareness, written into `participants.tsv` without touching the other columns.
- A new capture with its full BIDS name and folder, which never overwrites an existing XDF.
- Runs and stops LabRecorderCLI, stores the LSL times of the recording and proposes the axis markers from the XDF or the game's NDJSON.
- Writes the TET configuration file and copies it to the tablet over ADB, brings the video over from the headset or the tablet, and runs `integridad.py` on the finished capture.

## Repository layout

| Path | Contents |
|---|---|
| [`tet-app/`](tet-app/) | The web apps (Vite + TypeScript, tests, scripts): `src/core/` is shared, `src/kid/` is the video version (TET-Kid) and `src/tet/` the whole-session one. |
| [`tet-lab/`](tet-lab/) | The researcher's app on the recording PC: a local page served by Python (no npm, no new dependencies). |
| [`SPEC-tet-video.md`](SPEC-tet-video.md) | Full specification of TET-Kid, the video version (in Spanish). |
| [`SPEC-tet.md`](SPEC-tet.md) | Specification of TET, the no-video version: the whole-session curve (in Spanish). |
| [`SPEC-tet-lab.md`](SPEC-tet-lab.md) | Specification of tet-lab, the researcher's app on the recording PC (in Spanish). |
| [`PLAN-tet-dos-versiones.md`](PLAN-tet-dos-versiones.md) | Plan for the two versions and the researcher's decisions (in Spanish). |
| [`GAME-SPECS.md`](GAME-SPECS.md) | What the game must do (flashes, markers, event names) so traces can be synchronized. |
| [`reference/prototype.html`](reference/prototype.html) | Single-file prototype, behavior reference only. |
| [`test_files/`](test_files/) | A real Quest recording, its XDF and events CSV, used for testing. |

## Getting started

Requires **Node.js 20+** (developed with Node 24 LTS). Inside `tet-app/`:

```bash
npm install          # first time only
npm run dev:kid      # dev server for TET-Kid (no service worker)
npm run dev:tet      # dev server for TET
npm test             # Vitest (both apps)
npm run build        # tsc + both builds (dist/kid and dist/tet) + service worker
npm run preview:kid  # serves dist/kid (with service worker)
```

Convert an XDF recording to the events CSV (Python 3 with `pyxdf`):

```bash
python scripts/xdf_a_eventos.py ../test_files/<file>.xdf -o eventos.csv
python -m unittest discover -s scripts -p "test_*.py"
```

Other helper scripts in `tet-app/scripts/` turn a set of captures into a BIDS dataset (`xdf_a_bids.py`), check one capture (`integridad.py`), redo the synchronization of a TET-Kid session (`corregir_tet.py`) and fetch the videos from the headset or the tablet (`quest_videos.py`, `tablet_videos.py`).

The researcher's app, inside `tet-lab/` (Python 3, no npm):

```bash
python servidor.py                               # opens http://127.0.0.1:8765 (localhost only)
python -m unittest discover -s . -p "test_*.py"
```

Publish the compiled app to GitHub Pages (requires a clean working tree and SSH access):

```bash
bash scripts/deploy-pages.sh
```

## Tech stack

Vite 8, TypeScript (strict), `vite-plugin-pwa`, Vitest. Runtime dependencies: only [`idb`](https://github.com/jakearchibald/idb) and [`fflate`](https://github.com/101arrowz/fflate). Fonts (Baloo 2, Nunito, OFL) are served locally. `tet-lab` is plain Python with the standard library (plus `pyxdf` for reading XDF files) and its page uses no front-end dependencies.

## Status

TET-Kid is built and reviewed. TET and `tet-lab` are built and tested in the browser end to end; what is left is a real capture at the lab (with LabRecorderCLI and the EEG cap), the field test on the tablet and the pilot with children.

## Language

The app interface, code comments and project documents are in Spanish; this README is provided in English and Spanish.

## Reference

Jachs, B., Camino Garcia, M., Canales-Johnson, A., & Bekinschtein, T. A. (2022). *Drawing the experience dynamics of meditation*. bioRxiv. https://doi.org/10.1101/2022.03.04.482237

## License

[MIT](LICENSE) © 2026 Jorge Rivera.
