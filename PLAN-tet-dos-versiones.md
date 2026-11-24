# Plan de trabajo: TET y TET-Kid

Escrito el 2026-11-23, con las decisiones del investigador de ese día.

## Las dos versiones

**TET** (nueva). Sin video. Terminada la sesión, el participante dibuja con el dedo la curva
completa de cada dimensión sobre el eje de tiempo de la sesión, como en la gráfica clásica de
*Temporal Experience Tracing*: eje de 0 a END, escala de minutos y los marcadores de los eventos
debajo. Las dimensiones no las escribe quien traza: llegan ya definidas por el investigador.

**TET-Kid** (la de hoy, `tet-video/`). El niño ve la grabación de su propia partida y traza
mientras la mira, con el trazo, el deslizador o los botones. No cambia de comportamiento: solo
de nombre y de sitio.

**tet-lab** (nueva). La app del investigador, en el PC de la captura: participantes, experimentos,
dimensiones, el archivo de configuración que se lleva a la tablet y el control de LabRecorderCLI.

## Decisiones del investigador (2026-11-23)

1. **El trazo de TET es retrospectivo, de un tirón:** se dibuja la curva entera de izquierda a
   derecha al terminar la sesión, con el eje completo a la vista, y se puede volver atrás a
   corregir un tramo. No hay línea que avance sola.
2. **La configuración llega a la tablet en un archivo JSON**, que se elige con el selector de
   archivos igual que hoy se elige el CSV de eventos. Funciona sin red y sin dependencias nuevas.
3. **tet-lab es una página local en Python**: un servidor pequeño que el investigador abre en el
   navegador del PC de captura (localhost). Mismo lenguaje de los scripts que ya existen y puede
   lanzar LabRecorderCLI.
4. **Las columnas de los CSV no cambian.** `tiempo_video_s` se sigue llamando así en las dos apps,
   aunque en TET signifique «segundo de la sesión». `integridad.py`, `corregir_tet.py` y
   `xdf_a_bids.py` siguen funcionando sin tocarlos.

## Estructura del repositorio

```
tet-kid/     la app de hoy (tet-video renombrada): video, trazo/deslizador/botones
tet/         la app nueva: trazo con el dedo sobre la sesión completa, sin video
  src/core/  lo común a las dos: datos, exportación, IndexedDB, estilos, fuentes
tet-lab/     la app del investigador (Python): participantes, experimentos, LabRecorderCLI
```

Las dos apps web viven en el mismo paquete npm con dos configuraciones de Vite
(`dist/kid/` y `dist/tet/`): un solo `npm install`, un solo `npm test`, dos PWA instalables con su
propio ícono y su propio service worker. `deploy-pages.sh` publica las dos.

## Qué se reutiliza del código actual

De las 5 979 líneas de `tet-video/src`:

| Se reutiliza tal cual | Se escribe de nuevo para TET | TET no lo usa |
|---|---|---|
| `trace/trace.ts` (buffer de 10 Hz, interpolación, cobertura) | `trace/render.ts`: el lienzo de la sesión completa | `players/*` |
| `data/export.ts`, `data/download.ts` | `trace/recorder.ts`: trazo retrospectivo en vez de pasadas | `data/flash.ts`, `players/flashScan.ts` |
| `data/storage.ts`, `summary.ts`, `device.ts` | `screens/tracing.ts`: dibujar con el dedo | `screens/flashReview.ts` |
| `styles.css`, tokens y fuentes | `screens/setup.ts`: la configuración llega del investigador | `data/window.ts` |

`Trace.setRange(t0, v0, t1, v1)` ya rellena por interpolación entre dos puntos del dedo, en
cualquier orden: es el corazón del dibujo y ya está probado.

## Dos ventajas que trae el cambio

**LabRecorderCLI acaba con el lío de la plantilla.** La versión gráfica no tiene campo *Run* y no
interpreta los corchetes; la CLI recibe el nombre del archivo ya armado, así que `tet-lab` compone
`sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg.xdf` con las mismas reglas que ya tiene
`xdf_a_bids.py`.

**El tiempo LSL sale gratis.** En TET-Kid el puente entre el video y LSL son los destellos. En TET
el que lanzó la grabación es `tet-lab`, así que conoce el instante LSL en que empezó y terminó la
sesión y lo escribe en el archivo de configuración. El paso de «segundo de la sesión» a
`tiempo_lsl_s` queda en un desfase y una escala, sin detección de destellos.

## Fases

| Fase | Qué se hace | Cómo se revisa |
|---|---|---|
| **0** | SPEC de las dos apps nuevas (`SPEC-tet.md`, `SPEC-tet-lab.md`) con las preguntas de abajo resueltas | El investigador lee el SPEC |
| **1** | Reorganización: `tet-video` → `tet-kid`, extraer `src/core/`, dos builds, publicar las dos. **Sin cambios de comportamiento** | Las 258 pruebas siguen verdes; TET-Kid se ve igual |
| **2** | TET: motor del trazo retrospectivo (lógica pura, sin DOM) y el lienzo con la escala de minutos y los marcadores | Pruebas nuevas en Vitest |
| **3** | TET: pantallas (inicio, instrucciones, práctica, dimensión por dimensión, final), con la exportación y el IndexedDB de siempre | Prueba en la tablet, con dedos |
| **4** | TET: lectura del archivo de configuración, marcadores en el eje y paso a tiempo LSL | Una sesión completa de prueba |
| **5** | tet-lab: participantes, experimentos y dimensiones; el archivo para la tablet; las carpetas BIDS | Prueba en el PC de captura |
| **6** | tet-lab: LabRecorderCLI (empezar, parar, nombre BIDS correcto) e `integridad.py` al terminar | Una captura real de principio a fin |
| **7** | Prueba integrada de las dos apps y publicación | Revisión final |

Al final de cada fase: pruebas, build, resumen y **detenerse a esperar la revisión**.

## Preguntas que faltan resolver en la fase 0

1. **¿Quién traza en TET?** ¿El mismo niño del estudio, un adulto, el investigador? De eso dependen
   el lenguaje de la interfaz, el tamaño de los controles y si hace falta una práctica.
2. **Los marcadores del eje** (las S y las H de la gráfica de ejemplo): ¿salen del XDF o del NDJSON
   del juego, o los escribe el investigador a mano en `tet-lab`? ¿Cuántos puede haber?
3. **La duración de la sesión:** ¿la que diga la grabación de LabRecorder, o la escribe el
   investigador?
4. **¿Hay práctica en TET?** Si la hay, ¿sobre qué sesión de ejemplo?
5. **Sesiones largas:** si una sesión dura 60 minutos, ¿todo el eje cabe en una pantalla (como la
   gráfica de ejemplo) o hace falta acercar y desplazar?
6. **¿El participante ve las dimensiones que ya dibujó** mientras traza la siguiente, o cada una
   empieza en blanco?
7. **¿Cuántas dimensiones como máximo?**
8. **LabRecorderCLI:** qué streams se esperan y qué hace `tet-lab` si falta alguno al empezar.

## Respuestas del investigador (2026-11-24)

Las tres preguntas que trancaban, resueltas:

1. **Traza el mismo niño del estudio.** Lenguaje sencillo, controles grandes y la misma línea
   gráfica de TET-Kid; la práctica tiene sentido (pregunta 4).
2. **Los marcadores del eje salen del XDF o del NDJSON del juego.** `tet-lab` los extrae de la
   captura y los escribe en el archivo de configuración; la app solo los dibuja.
3. **Toda la sesión cabe en una pantalla.** Como la gráfica clásica: el eje completo a la vista y
   el trazo de un tirón, sin acercar ni desplazar. Motor de dibujo simple.

Y tres de estructura, para poder hacer la fase 1:

4. **Una sola carpeta `tet-app/`** (hoy `tet-video/`), con `src/core/`, `src/kid/` y `src/tet/`
   dentro, un solo `package.json` y dos configuraciones de Vite. Los scripts de Python se quedan
   en `tet-app/scripts/`. Los comandos pasan de `cd tet-video` a `cd tet-app`.
5. **La publicación queda en `/kid/` y `/tet/`**, con un índice en la raíz. Ojo: la PWA ya
   instalada en la tablet y el enlace de hoy dejan de servir; hay que reinstalarla desde
   `https://gitorivera.github.io/tet-app/kid/`.
6. **La fase 1 crea ya el esqueleto de TET** (pantalla mínima que compila y se instala), para
   dejar probadas las dos builds y las dos PWA.

## Las cinco preguntas restantes, resueltas (2026-11-24)

Con esto la fase 0 queda cerrada y nacen [SPEC-tet.md](SPEC-tet.md) y
[SPEC-tet-lab.md](SPEC-tet-lab.md).

7. **La duración de la sesión sale de la grabación de LabRecorder** (`fin_lsl_s − inicio_lsl_s`),
   con un campo en `tet-lab` para corregirla a mano; si se corrige, la escala del tiempo LSL deja
   de ser 1 y se avisa.
8. **Hay práctica**, y es del mismo tipo que la tarea: un eje de 10 minutos con una historieta de
   8 viñetas de valor conocido, y la correlación de Pearson de siempre.
9. **Cada dimensión empieza en blanco:** el niño no ve las que ya dibujó. Todas juntas se ven solo
   en el resumen del final.
10. **Máximo 6 dimensiones** por sesión (hoy se usan 4).
11. **Si falta un stream al empezar, `tet-lab` avisa y deja seguir**, con una confirmación extra:
    hace falta porque hay pasadas sin gorro (modalidad `beh`).
