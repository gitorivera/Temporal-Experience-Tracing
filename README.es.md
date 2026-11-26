# Temporal Experience Tracing (TET)

[🇬🇧 English](README.md) · 🇪🇸 Español

Dos aplicaciones web progresivas (PWA), funcionales sin conexión, para el **trazado de experiencia temporal (TET)**, más la app del investigador en el PC de la captura, desarrolladas para un proyecto de doctorado de la Universidad Tecnológica de Pereira (UTP, Colombia).

El estudio compara el engagement de niños al jugar un juego gamificado de rehabilitación cognitiva en **realidad mixta (Meta Quest)** frente a **tablet**. El engagement se mide de dos formas:

- **EEG** (OpenBCI Cyton, eventos del juego por Lab Streaming Layer, LSL).
- **TET** (adaptado de Jachs et al., 2022): después de jugar, el niño ve en una tablet la grabación de su partida y traza cómo se sentía en cada momento, una dimensión a la vez.

Las herramientas de trazado corren en una **tablet Android sin conexión a internet** y producen archivos CSV/JSON que se pueden alinear con el EEG mediante tiempos LSL. Son dos:

- **TET-Kid** (`src/kid/`): el niño ve la grabación de su propia partida y traza mientras la mira.
- **TET** (`src/tet/`): sin video; la sesión entera cabe en un solo eje de tiempo y la curva se dibuja de un tirón. La sesión no se escribe a mano: la tablet lee un **archivo de configuración** (JSON) que prepara `tet-lab`.

**tet-lab** ([`tet-lab/`](tet-lab/)) es la tercera pieza: una página local servida por Python en el PC de la captura. Guarda los participantes, hace la grabación de LSL con LabRecorderCLI, saca los marcadores del eje del XDF (o del NDJSON del juego), escribe el archivo de configuración para la tablet de TET, trae el video del visor o de la tablet y revisa la captura al terminar.

> **Apps en línea:** [TET-Kid](https://gitorivera.github.io/tet-app/kid/) y [TET](https://gitorivera.github.io/tet-app/tet/) (solo las versiones compiladas, publicadas desde el repositorio público aparte [`gitorivera/tet-app`](https://github.com/gitorivera/tet-app)).

## Características

### TET-Kid (con video)

- Pantalla de configuración del investigador: código del participante, condición, dimensiones (nombre, pregunta, etiquetas, modo trazo o deslizador), video del juego y CSV de eventos.
- Pantalla de trazado para el niño: controles grandes, grabación a 10 Hz, línea de tiempo con los eventos clave del juego y práctica con una grabación de ejemplo incluida.
- **Sincronización por tramos video ↔ LSL** con varios destellos blancos que el juego dibuja y marca con LSL; detección automática de destellos en el video y tabla de revisión.
- **Ventana de trazado**: el niño ve y traza solo desde el primer destello de sincronía hasta el último (recorte virtual; el archivo de video no cambia).
- Exportación: tres CSV y un JSON por sesión, ZIP de las sesiones guardadas y envío desde la tablet.
- Sesiones guardadas en IndexedDB; funciona sin conexión una vez instalada.
- Script auxiliar que convierte una grabación LSL `.xdf` en el CSV de eventos que lee la app.

### TET (sesión completa, sin video)

- La sesión llega en un archivo de configuración: participante, duración, marcadores del eje, dimensiones, práctica y los tiempos de LSL, con sus propios mensajes de validación.
- Un solo eje de tiempo con los marcadores que el niño reconoce; la curva se traza de un tirón, con la misma grabación a 10 Hz, la práctica y las mismas exportaciones que TET-Kid.
- Los tiempos de LSL vienen de LabRecorder, no de los destellos: no hace falta video ni sincronización.
- Las dos apps comparten `src/core/` y la misma base de IndexedDB, así que las sesiones guardadas de una aparecen en la otra.

### tet-lab (la app del investigador en el PC de la captura)

- Participantes con su número BIDS, condición, orden y *awareness*, que se escriben en `participants.tsv` sin tocar las demás columnas.
- Una captura nueva con su nombre BIDS completo y su carpeta, que nunca sobrescribe un XDF que ya exista.
- Lanza y para LabRecorderCLI, guarda los tiempos de LSL de la grabación y propone los marcadores del eje a partir del XDF o del NDJSON del juego.
- Escribe el archivo de configuración de TET y lo copia a la tablet por ADB, trae el video del visor o de la tablet y corre `integridad.py` sobre la captura terminada.

## Estructura del repositorio

| Ruta | Contenido |
|---|---|
| [`tet-app/`](tet-app/) | Las apps web (Vite + TypeScript, pruebas, scripts): `src/core/` es lo común, `src/kid/` la versión con video (TET-Kid) y `src/tet/` la de la sesión completa. |
| [`tet-lab/`](tet-lab/) | La app del investigador en el PC de la captura: una página local servida por Python (sin npm y sin dependencias nuevas). |
| [`SPEC-tet-video.md`](SPEC-tet-video.md) | Especificación completa de TET-Kid (la versión con video). |
| [`SPEC-tet.md`](SPEC-tet.md) | Especificación de TET, la versión sin video: la curva de la sesión completa. |
| [`SPEC-tet-lab.md`](SPEC-tet-lab.md) | Especificación de tet-lab, la app del investigador en el PC de la captura. |
| [`PLAN-tet-dos-versiones.md`](PLAN-tet-dos-versiones.md) | Plan de las dos versiones y las decisiones del investigador. |
| [`GAME-SPECS.md`](GAME-SPECS.md) | Lo que debe hacer el juego (destellos, marcadores, nombres de eventos) para poder sincronizar las trazas. |
| [`reference/prototype.html`](reference/prototype.html) | Prototipo de un solo archivo, solo como referencia de comportamiento. |
| [`test_files/`](test_files/) | Una grabación real de la Quest, su XDF y su CSV de eventos, para pruebas. |

## Primeros pasos

Requiere **Node.js 20 o posterior** (se desarrolló con Node 24 LTS). Dentro de `tet-app/`:

```bash
npm install          # solo la primera vez
npm run dev:kid      # servidor de desarrollo de TET-Kid (sin service worker)
npm run dev:tet      # servidor de desarrollo de TET
npm test             # Vitest (las dos apps)
npm run build        # tsc + las dos compilaciones (dist/kid y dist/tet) + service worker
npm run preview:kid  # sirve dist/kid (con service worker)
```

Convertir una grabación XDF en el CSV de eventos (Python 3 con `pyxdf`):

```bash
python scripts/xdf_a_eventos.py ../test_files/<archivo>.xdf -o eventos.csv
python -m unittest discover -s scripts -p "test_*.py"
```

Los demás scripts de `tet-app/scripts/` arman el conjunto BIDS a partir de las capturas (`xdf_a_bids.py`), revisan una captura (`integridad.py`), rehacen la sincronización de una sesión de TET-Kid (`corregir_tet.py`) y traen los videos del visor o de la tablet (`quest_videos.py`, `tablet_videos.py`).

La app del investigador, dentro de `tet-lab/` (Python 3, sin npm):

```bash
python servidor.py                               # abre http://127.0.0.1:8765 (solo local)
python -m unittest discover -s . -p "test_*.py"
```

Publicar la app compilada en GitHub Pages (exige que no haya cambios sin commit y acceso SSH):

```bash
bash scripts/deploy-pages.sh
```

## Tecnologías

Vite 8, TypeScript (modo estricto), `vite-plugin-pwa`, Vitest. Dependencias de ejecución: solo [`idb`](https://github.com/jakearchibald/idb) y [`fflate`](https://github.com/101arrowz/fflate). Las fuentes (Baloo 2, Nunito, OFL) se sirven localmente. `tet-lab` es Python puro con la biblioteca estándar (más `pyxdf` para leer los XDF) y su página no usa dependencias de front-end.

## Estado

TET-Kid está construida y revisada. TET y `tet-lab` están construidas y probadas de punta a punta en el navegador; faltan una captura de verdad en el laboratorio (con LabRecorderCLI y el gorro de EEG), la prueba en la tablet real y el piloto con niños.

## Idioma

La interfaz de la app, los comentarios del código y los documentos del proyecto están en español; este README se ofrece en inglés y en español.

## Referencia

Jachs, B., Camino Garcia, M., Canales-Johnson, A., & Bekinschtein, T. A. (2022). *Drawing the experience dynamics of meditation*. bioRxiv. https://doi.org/10.1101/2022.03.04.482237

## Licencia

[MIT](LICENSE) © 2026 Jorge Rivera.
