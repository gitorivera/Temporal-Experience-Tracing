# SPEC — tet-lab, la app del investigador

Versión 1 · 2026-11-24 · escrito con las decisiones del investigador de los días 23 y 24 de
noviembre (ver [PLAN-tet-dos-versiones.md](PLAN-tet-dos-versiones.md)).

`tet-lab` es la tercera pata del proyecto, junto a **TET** ([SPEC-tet.md](SPEC-tet.md)) y
**TET-Kid** ([SPEC-tet-video.md](SPEC-tet-video.md)). Corre en el **computador de la captura** y
hace lo que hoy se hace a mano: nombrar bien los archivos, lanzar y parar LabRecorder, sacar los
marcadores de la grabación y preparar el archivo que se lleva a la tablet.

## 1. Qué problema resuelve

Hoy, una captura exige: abrir LabRecorder, escribir seis campos de la plantilla sin equivocarse,
grabar, parar, traer el video del visor o de la tablet con `quest_videos.py` o
`tablet_videos.py`, correr `integridad.py` y, en la tablet, escribir a mano el participante y las
dimensiones. Cada paso es una oportunidad de error, y algunos ya costaron capturas (la plantilla
con `%r` y los corchetes, el Study Root apuntando una carpeta más arriba).

`tet-lab` junta todo eso en una página local:

1. **Antes:** elegir participante, condición y dimensiones; componer el nombre BIDS; comprobar que
   los streams de LSL están ahí.
2. **Durante:** arrancar y parar LabRecorderCLI, con el tiempo de grabación a la vista.
3. **Después:** leer el XDF, sacar los marcadores de la sesión, escribir el archivo de
   configuración de TET y pasarlo a la tablet; traer el video y el NDJSON; correr `integridad.py`.

**Dos ventajas que trae la CLI.** La versión gráfica de LabRecorder no tiene campo *Run* y no
interpreta los corchetes de la plantilla; la CLI recibe el nombre ya armado, así que `tet-lab`
compone `sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg.xdf` con las mismas reglas que ya
tiene `xdf_a_bids.py`. Y como es `tet-lab` quien lanza la grabación, **conoce el instante LSL en
que empezó y terminó la sesión**: el tiempo LSL de las trazas de TET sale de un desfase, sin
destellos.

## 2. Usuario y entorno

- Un solo usuario: el investigador, en el PC de la captura (Windows).
- Se abre en el navegador del mismo PC, en `http://127.0.0.1:8765`. **No escucha en la red**: solo
  en la interfaz local, porque maneja datos de menores.
- Sin cuentas ni contraseñas: lo que protege los datos es que no sale del computador.

## 3. Stack técnico

- **Python 3** con la biblioteca estándar (`http.server`, `json`, `subprocess`, `pathlib`), sin
  framework. Es el mismo lenguaje de los scripts que ya existen y puede lanzar LabRecorderCLI.
- Para leer el XDF, `pyxdf` y `numpy`, que ya se usan en `xdf_a_eventos.py` y `xdf_a_bids.py`.
- La interfaz es HTML y JavaScript sin dependencias, servido por el propio Python. No se compila
  nada: `tet-lab` no entra en el paquete npm de `tet-app/`.
- **Reutiliza los módulos que ya existen** importándolos, no copiándolos: `xdf_a_eventos.py` (leer
  `JuegoEventos`), `quest_videos.py` y `tablet_videos.py` (ADB, traer video y NDJSON),
  `integridad.py` y `xdf_a_bids.py` (reglas de los nombres BIDS).

## 4. Estructura

```
tet-lab/
  servidor.py        servidor local y rutas de la API
  capturas.py        el estado de una captura: nombres, rutas, bitácora
  lsl.py             qué streams se ven (resolve) y LabRecorderCLI (arrancar, parar)
  marcadores.py      del XDF o del NDJSON a los marcadores del eje de TET
  config_tet.py      escribe el JSON de configuración y lo pasa a la tablet
  datos/
    participantes.json  participantes, condición y orden
    dimensiones.json    plantillas de dimensiones
    ajustes.json        Study Root, ruta de LabRecorderCLI, serie de la tablet
  web/
    index.html, app.js, estilo.css
  test_*.py          pruebas con unittest, como el resto de los scripts
```

Todo lo que calcula algo (nombres, marcadores, validación) va en un módulo con pruebas; el
servidor solo enruta.

## 5. Pantallas

### 5.1 Participantes

Tabla con código, condición de la primera sesión (RM o Tablet), fecha de nacimiento o edad,
notas y el número BIDS (`sub-001`). Se puede agregar, editar y archivar, nunca borrar.
Al guardar, `tet-lab` actualiza `participants.tsv` del conjunto BIDS con las columnas que ya
tiene (`order`, `awareness`), sin tocar las demás.

### 5.2 Dimensiones

Las plantillas de dimensiones (nombre, pregunta, etiqueta inferior, etiqueta superior), con las
cuatro de siempre precargadas. Se eligen al preparar cada captura. **Máximo 6 por sesión**
(decisión del investigador, 2026-11-24).

### 5.3 Nueva captura

Un formulario corto: participante, sesión (`ses-`), condición/`acq-` (quest o tablet),
`run-` (el *Exp num*, que vuelve a 1 en cada participante), modalidad (`eeg` si hay gorro, `beh`
si no) y las dimensiones de esta sesión.

Debajo, en vivo:

- **El nombre que va a quedar**, completo, con su carpeta:
  `sourcedata/sub-001/ses-001/eeg/run-001_acq-quest/sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg.xdf`
- **Los streams que se ven ahora mismo** (nombre, tipo, canales, ritmo), refrescados cada 2 s.
- Un aviso si ya existe un archivo con ese nombre: `tet-lab` **nunca sobrescribe**.

### 5.4 Durante la captura

Botón grande **«Empezar»** y, mientras graba: el tiempo transcurrido, los streams que entraron, el
tamaño del archivo y **«Parar»**. Nada más, para no estorbar.

### 5.5 Al terminar

Una lista de pasos que se van marcando solos, cada uno con su mensaje:

1. Archivo cerrado y comprobado (existe, pesa más de 0, se abre con `pyxdf`).
2. Marcadores sacados de la grabación (§7).
3. Archivo de configuración de TET escrito y, si la tablet está conectada, copiado a ella (§8).
4. Video y NDJSON traídos del visor o de la tablet (`quest_videos.py sesion` /
   `tablet_videos.py sesion`), si el investigador lo pide.
5. `integridad.py` sobre la carpeta de la captura, con su informe a la vista.

Cada paso se puede repetir por separado si falla.

## 6. LabRecorderCLI

- La ruta del ejecutable se configura una vez en `ajustes.json`; si no está, `tet-lab` lo dice y
  no deja empezar.
- `tet-lab` crea las carpetas de la plantilla antes de llamar a la CLI y le pasa el **nombre
  completo ya armado**, con las consultas de los streams que espera.
- **Streams esperados:** el del juego, `JuegoEventos`, y el de EEG cuando la modalidad es `eeg`.
  `ColorQuestMarkers` se ignora, como en `xdf_a_eventos.py`.
- **Si falta alguno, se avisa y se deja seguir** (decisión del investigador, 2026-11-24): la
  pantalla dice cuáles ve y cuáles no, en rojo, y el botón «Empezar» pide una confirmación extra.
  Hace falta así porque hay pasadas sin gorro (modalidad `beh`) y porque el juego a veces se abre
  después.
- Al parar, `tet-lab` guarda en la bitácora de la captura el instante LSL de inicio y de fin que
  reporta la grabación; de ahí salen `inicio_lsl_s` y `fin_lsl_s` del archivo de TET.
- La forma exacta de invocar la CLI (argumentos y cómo se le pide parar) **se comprueba con el
  binario real en la fase 6**; el módulo `lsl.py` la aísla para que el resto no dependa de ella.

## 7. Marcadores del eje

Los marcadores que verá el niño en TET **salen del XDF o del NDJSON del juego** (decisión del
investigador, 2026-11-24): el investigador no los escribe a mano.

- Fuente preferida: el stream `JuegoEventos` del XDF, leído con el código de `xdf_a_eventos.py`.
  Si no está, el NDJSON de la sesión, que `quest_videos.py` y `tablet_videos.py` ya traen.
- Se proponen los mismos que ve el niño hoy en TET-Kid (`childEvents` de `src/kid/data/events.ts`):
  los combos de 3 aciertos, los premios y los inicios de partida y de nivel. Ni errores, ni fin de
  partida, ni los demás aciertos.
- `tet-lab` los muestra en una lista con su minuto y su etiqueta, y el investigador puede quitar
  los que sobren. **Si quedan más de 12 se avisa**: en el eje no caben las etiquetas.
- El tiempo va en **segundos de la sesión**: `t = t_lsl − inicio_lsl_s`. Los que caigan fuera de
  `[0, duracion_s]` se descartan con un aviso.
- Las etiquetas se pueden editar, porque las lee un niño: «inicio nivel 2» se cambia por
  «Nivel 2».

## 8. El archivo de configuración de la tablet

`tet-lab` escribe el JSON que describe [SPEC-tet.md §6](SPEC-tet.md), en la carpeta de la captura,
con el nombre `tet_{participante}_{ses}_{run}.json`.

- `duracion_s` sale de `fin_lsl_s − inicio_lsl_s`; el investigador la puede corregir a mano, y
  entonces se avisa que la escala del tiempo LSL deja de ser 1.
- `resolucion_s`: 1 s por defecto; `tet-lab` propone 5 s si la sesión pasa de 20 minutos y 10 s si
  pasa de 40.
- **Cómo llega a la tablet:** si está conectada por USB con depuración, `tet-lab` la copia con
  ADB a `Descargas` (el mismo código de `tablet_videos.py`); si no, se descarga desde la página y
  se copia a mano. La pantalla dice cuál de los dos pasó.
- El mismo archivo queda en la carpeta de la captura, así que la sesión se puede volver a armar.

## 9. Casos límite que deben funcionar

- LabRecorderCLI no está donde dice `ajustes.json`.
- Ya existe un archivo con el nombre compuesto: no se sobrescribe, se dice qué `run-` sigue libre.
- La captura se para a los pocos segundos: el XDF existe pero no tiene marcadores; se avisa y no se
  escribe el archivo de TET.
- El stream del juego llegó, pero sin ningún evento de los que ve el niño: la lista de marcadores
  queda vacía y TET dibuja solo la escala de minutos.
- La tablet no está conectada: el archivo se descarga y el paso queda marcado como pendiente.
- Dos capturas del mismo participante el mismo día: `run-` las separa.
- El navegador se cierra mientras graba: la grabación sigue (es otro proceso) y al volver a abrir
  la página `tet-lab` la vuelve a tomar.

## 10. Criterios de aceptación

1. Una captura completa de principio a fin sin abrir LabRecorder a mano, con el archivo en la ruta
   BIDS correcta y el nombre que `xdf_a_bids.py` sabe leer.
2. `xdf_a_bids.py` convierte esa captura sin avisos nuevos.
3. El archivo de configuración se abre en TET en la tablet y la sesión empieza sin tocar nada más.
4. `integridad.py` sale sin errores sobre la carpeta de la captura.
5. El servidor no responde desde otro computador de la red.
6. Las pruebas de Python siguen verdes y las nuevas cubren los nombres, los marcadores y la
   validación del archivo de configuración.

## 11. Fuera de alcance (por ahora)

- Análisis o gráficas de los datos: para eso están los scripts y el conjunto BIDS.
- Varios usuarios, cuentas o acceso desde otro computador.
- Controlar el juego o el visor: `tet-lab` solo graba y organiza.
- Editar el XDF.

## 12. Fases de trabajo

| Fase | Qué se hace | Cómo se revisa |
|---|---|---|
| **5** | Participantes, dimensiones, el nombre BIDS, el archivo para la tablet y las carpetas | Prueba en el PC de captura |
| **6** | LabRecorderCLI (empezar, parar, streams), marcadores del XDF e `integridad.py` al terminar | Una captura real de principio a fin |

Al final de cada fase: pruebas, resumen y **detenerse a esperar la revisión**.
