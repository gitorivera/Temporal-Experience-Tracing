# SPEC — Trazado de experiencia de la sesión completa (TET)

Versión 1 · 2026-11-24 · escrito con las decisiones del investigador de los días 23 y 24 de
noviembre (ver [PLAN-tet-dos-versiones.md](PLAN-tet-dos-versiones.md)).

Esta es la **app TET**, la versión sin video. La versión con video, donde el niño ve la grabación
de su partida y traza mientras la mira, es **TET-Kid** y tiene su propia especificación en
[SPEC-tet-video.md](SPEC-tet-video.md). Las dos viven en [tet-app/](tet-app/) y comparten
`src/core/`.

## 1. Contexto

Terminada la sesión de juego, el niño dibuja con el dedo la curva completa de cada dimensión sobre
el eje de tiempo de la sesión, como en la gráfica clásica de *Temporal Experience Tracing*
(Jachs et al., 2022): el eje va de 0 al final de la sesión, con la escala de minutos y los
marcadores de los momentos importantes debajo.

Dos cosas la separan de TET-Kid:

1. **El trazo es retrospectivo y de un tirón.** No hay video ni línea que avance sola: el eje
   completo está a la vista desde el principio y el niño dibuja de izquierda a derecha, pudiendo
   volver a un tramo a corregirlo.
2. **La configuración no se escribe en la tablet.** Llega en un archivo JSON que prepara
   `tet-lab` en el computador de la captura (ver [SPEC-tet-lab.md](SPEC-tet-lab.md)) y que se
   elige con el selector de archivos, igual que hoy se elige el CSV de eventos.

Como `tet-lab` es quien lanzó la grabación de LabRecorder, conoce el instante LSL en que empezó y
terminó la sesión: el paso de «segundo de la sesión» a `tiempo_lsl_s` queda en un desfase y una
escala, **sin detección de destellos**.

## 2. Usuarios

- **El niño del estudio traza** (decisión del investigador, 2026-11-24). El lenguaje, el tamaño de
  los controles y la práctica son los mismos de TET-Kid.
- **El investigador** prepara la sesión en `tet-lab`, carga el archivo en la tablet y se queda con
  los resultados al final.

## 3. Stack técnico y código compartido

El de TET-Kid: Vite 8, TypeScript 7 estricto, `vite-plugin-pwa`, Vitest 5, y solo `idb` y `fflate`
como dependencias de ejecución. Funciona **sin conexión** una vez instalada.

De `src/core/` se usa tal cual:

| Módulo | Para qué |
|---|---|
| `trace.ts` | buffer a 10 Hz, `setRange` con interpolación, cobertura |
| `state.ts` | `Dimension`, `DimensionRecord`, `SessionData` |
| `export.ts`, `download.ts` | los 3 CSV, el JSON, descargar y compartir |
| `storage.ts` | IndexedDB y el ZIP de sesiones |
| `summary.ts`, `practice.ts` | resumen del final y correlación de Pearson |
| `device.ts`, `time.ts`, `styles.css` | pantalla completa, wake lock, formato de tiempo, tema |

`Trace.setRange(t0, v0, t1, v1)` rellena por interpolación entre dos puntos del dedo **en
cualquier orden**: es el corazón del dibujo y ya está probado.

## 4. Estructura del proyecto

```
tet-app/src/tet/
  index.html
  main.ts            arranque y enrutado entre pantallas
  config.ts          lectura y validación del archivo JSON de tet-lab
  state.ts           Config de TET y plan de sesión (reexporta core/state.ts)
  axis.ts            escala de minutos: paso de las marcas y posición de los marcadores
  practice.ts        la historieta de práctica y su curva conocida
  trace/
    recorder.ts      trazo retrospectivo: trazos, deshacer, cobertura
    render.ts        el lienzo de la sesión completa (eje, marcadores, curva)
  screens/
    setup.ts         inicio: cargar el archivo, revisar y comenzar
    tracing.ts       instrucciones, práctica y dimensión por dimensión
    done.ts          pantalla final
    savedSessions.ts tabla de sesiones guardadas (igual que en TET-Kid)
```

Las pantallas no hacen cuentas: `axis.ts`, `practice.ts` y `trace/recorder.ts` son lógica pura y
se prueban con Vitest sin navegador.

## 5. Flujo de la aplicación

```
Inicio (investigador)
  └─ cargar el archivo de configuración → revisar → «Comenzar sesión»
       └─ Instrucciones (niño)
            └─ Práctica (si está activada)
                 └─ Dimensión 1 … N (en el orden del plan)
                      └─ Pantalla final
```

## 6. Archivo de configuración (entrada)

Un JSON que escribe `tet-lab`. Se elige con el selector de archivos; la app no necesita red.

```json
{
  "version": 1,
  "app": "tet",
  "participante": "P01",
  "condicion": "RM",
  "sesion": {
    "id": "sub-001_ses-001_run-001",
    "inicio_lsl_s": 1532.400,
    "fin_lsl_s": 2732.400,
    "duracion_s": 1200.0,
    "inicio_local": "2026-11-24T15:04:46.123-05:00"
  },
  "marcadores": [
    { "t": 0.0, "etiqueta": "Empezaste a jugar", "icono": "🚩" },
    { "t": 420.5, "etiqueta": "Nivel 2", "icono": "🚩" },
    { "t": 931.2, "etiqueta": "Premio", "icono": "🎁" }
  ],
  "dimensiones": [
    { "nombre": "Diversión", "pregunta": "¿Cuánto te estabas divirtiendo?",
      "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo" }
  ],
  "orden_aleatorio": true,
  "practica": true,
  "resolucion_s": 5
}
```

Reglas:

- `t` de cada marcador va en **segundos de la sesión** (0 = inicio). Los marcadores llegan ya
  elegidos y traducidos por `tet-lab`: la app los dibuja todos, sin filtrar.
- `duracion_s` sale de la grabación de LabRecorder (`fin_lsl_s − inicio_lsl_s`); el investigador la
  puede corregir a mano en `tet-lab`, y entonces la escala del tiempo LSL deja de ser 1 (§10.2).
- **Máximo 6 dimensiones** (decisión del investigador, 2026-11-24); mínimo 1. Dos dimensiones no
  pueden llamarse igual.
- `resolucion_s` es el paso de `_ventanas.csv`; por defecto 1 s, y `tet-lab` propone 5 s o 10 s en
  sesiones largas.
- Si falta un campo obligatorio, si `duracion_s` no es un número mayor que 0, si hay más de 6
  dimensiones o si un marcador cae fuera de `[0, duracion_s]`, la app **no deja comenzar** y dice
  qué está mal, con el nombre del campo.
- Si `version` es mayor que la que entiende la app, se avisa y no se deja comenzar.

**Sin archivo** se puede comenzar una **sesión de ejemplo** (eje de 10 minutos, marcadores
inventados, las 4 dimensiones de siempre y sin tiempo LSL), para probar la tablet. La pantalla lo
avisa y el JSON de salida queda marcado con `"ejemplo": true`.

## 7. Pantalla de inicio (investigador)

- Botón grande **«Elegir archivo de configuración»**.
- Una vez leído, un resumen: participante, condición, duración de la sesión en minutos, cuántos
  marcadores, cuántas dimensiones y en qué orden, si hay práctica, y si trae tiempo LSL.
- Los errores de validación salen en rojo junto al campo que los causa.
- Debajo, la **tabla de sesiones guardadas** (la misma de TET-Kid, §12).
- «Comenzar sesión» pide pantalla completa y orientación horizontal y entrega el plan a la
  pantalla de trazado.
- Lo único editable en la tablet es la casilla de práctica; todo lo demás manda el archivo.

## 8. Pantalla de trazado (niño)

### 8.1 Disposición (tablet en horizontal)

```
┌───────────────────────────────────────────────┬─────────┐
│ Pregunta grande                               │ 2 de 4  │
├──────┬──────────────────────────────────────────────────┤
│      │                                                  │
│ Eje  │  Lienzo: la sesión completa                      │
│  Y   │                                                  │
│      │                                                  │
├──────┼──────────────────────────────────────────────────┤
│      │ Escala de minutos y marcadores                   │
├──────┴──────────────────────────────────────────────────┤
│ [↺ Repetir]  [↶ Deshacer]      [mensaje]      [Listo]   │
└─────────────────────────────────────────────────────────┘
```

- El lienzo ocupa todo el ancho disponible y **toda la sesión cabe en él**: no hay acercar ni
  desplazar (decisión del investigador, 2026-11-24).
- El eje Y es el de TET-Kid: etiqueta superior arriba, inferior abajo y círculos de tamaño
  creciente como escala visual sin palabras.
- Canvas escalado por `devicePixelRatio` y redimensionado con `ResizeObserver`.

### 8.2 El eje de tiempo

- Va de 0 a `duracion_s`, con el mismo origen y el mismo ancho que el lienzo: la posición x es el
  mismo instante arriba y abajo.
- **Escala de minutos:** `axis.ts` elige el paso rotulado de una lista (10, 15 y 30 s para
  sesiones muy cortas; 1, 2, 5, 10, 15, 30 y 60 minutos) tomando el menor que no deje más de 12
  marcas. Para cualquier sesión de más de un minuto eso cae siempre **entre 6 y 12 marcas**
  rotuladas. Entre ellas, marcas pequeñas sin texto a la quinta parte del paso.
- Las etiquetas van en minutos (`0`, `5`, `10`…, con `min` solo en la primera).
- Líneas horizontales de fondo en 0, 0,25, 0,5, 0,75 y 1, como en TET-Kid.

### 8.3 Marcadores

- Debajo del eje, cada marcador con su ícono y, si cabe, su etiqueta; una línea vertical punteada
  sube por el lienzo hasta arriba.
- Si dos marcadores quedan a menos de 40 px, solo el primero lleva etiqueta; tocarlos muestra la
  del resto.
- En la práctica se dibujan las viñetas de la historieta en lugar de marcadores (§9).

### 8.4 Interacción

- `pointerdown` sobre el lienzo empieza un **trazo**; `pointermove` lo continúa; `pointerup` o
  `pointercancel` lo cierra.
- Cada par de puntos consecutivos del dedo se graba con `setRange(t0, v0, t1, v1)`: el buffer se
  rellena por interpolación entre ellos, en cualquier dirección. Volver sobre un tramo lo
  **sobrescribe**: así se corrige.
- Conversión de la altura a valor: la misma de TET-Kid,
  `valor = clamp(1 − (y − padding) / (alto − 2·padding), 0, 1)` con padding de 14 px; y del ancho
  a tiempo, `t = clamp((x − izq) / ancho, 0, 1) · duracion_s`.
- `setPointerCapture`, `touch-action: none` y `preventDefault`, para que no se desplace ni haga
  zoom.
- Los tramos sin dibujar se ven **cortados** en la curva y el fondo de esa franja va en rojo claro.
- **«Deshacer»** devuelve el buffer a como estaba antes del último trazo (se guarda una copia por
  trazo, hasta 20); **«Repetir»** borra la dimensión entera y empieza en blanco, previa
  confirmación.
- Cada dimensión **empieza en blanco**: el niño no ve las que ya dibujó (decisión del
  investigador, 2026-11-24). Todas juntas se ven solo en el resumen del final.
- No hay valor inicial: antes del primer trazo el buffer está vacío (todo `NaN`).

### 8.5 Buffer de la dimensión

El de `core/trace.ts`, igual que en TET-Kid: `HZ = 10`, tamaño `n = ceil(duracion_s · HZ) + 1`,
valores iniciales `NaN`, `cobertura` = fracción de índices con dato. Una sesión de 60 minutos son
36 001 muestras: cabe de sobra en memoria y en el JSON.

### 8.6 Botón «Listo»

- Deshabilitado mientras el dedo está abajo.
- Cobertura 0: «Dibuja tu línea de principio a fin».
- Línea incompleta: «Falta un pedazo de la línea», con «Seguir dibujando» y «Seguir así»; los
  tramos que faltan se resaltan al mostrar el mensaje. Se considera completa con un hueco de hasta
  **2 muestras (0,2 s)**: sin esa tolerancia, empezar el trazo a dos píxeles del borde ya haría
  saltar el aviso.
- Al pulsarlo se guarda el registro de la dimensión, se guarda la sesión en IndexedDB y se pasa a
  la siguiente.

### 8.7 Pantalla y dispositivo

Igual que TET-Kid (§7.9 de su SPEC): pantalla completa, orientación horizontal, Screen Wake Lock
durante la sesión y respeto por `prefers-color-scheme` y `prefers-reduced-motion`.

## 9. Práctica

Hay práctica (decisión del investigador, 2026-11-24) y es **del mismo tipo que la tarea**:
retrospectiva, sobre un eje con marcadores.

- Eje de **10 minutos** con una **historieta de 8 viñetas** (emojis grandes) colocadas en su
  minuto; cada viñeta tiene un valor conocido entre 0 y 1.
- Pregunta: «¿Qué tan contento estaba el gatito?», etiquetas «Triste» y «Felicísimo».
- La curva esperada es la interpolación con coseno entre los valores de las viñetas, la misma
  técnica del perfil de velocidad de la pelota de TET-Kid, así que es determinista y se prueba sin
  navegador.
- Al terminar se calcula la **correlación de Pearson** entre el trazo (índices con dato) y la
  curva esperada en los mismos tiempos, con `practiceCorrelation` de `core/practice.ts`; con menos
  de 10 puntos devuelve `null`.
- Se interpreta con la frase de siempre (`core/summary.ts`): r ≥ 0,5 buena; 0,2 ≤ r < 0,5 parcial;
  r < 0,2 dudosa.
- La práctica se guarda como una dimensión más con `orden = 0`, igual que hoy.

## 10. Datos de salida

### 10.1 Archivos

Los mismos cuatro archivos de TET-Kid, con **las mismas columnas y el mismo nombre base**
(`TET_{participante}_{condicion}_{AAAA-MM-DD-HH-MM}`), para que `integridad.py`, `corregir_tet.py`
y `xdf_a_bids.py` sigan funcionando sin tocarlos (decisión del investigador, 2026-11-23). Los 3
CSV van en UTF-8 **con** BOM y el JSON **sin** BOM.

`tiempo_video_s` **se sigue llamando así** aunque aquí signifique «segundo de la sesión».

Diferencias de contenido, todas dentro de las columnas que ya existen:

| Campo | En TET |
|---|---|
| `modo` | siempre `trazo` |
| `pasada` | número del trazo (cada gesto del dedo), empezando en 1 |
| `pasadas` | cuántos trazos hizo en esa dimensión |
| `toques` | cuántos cambios de valor se registraron (igual que hoy: el largo del trazo crudo) |
| `saltos_video` | siempre 0: no hay video |
| `velocidad` | siempre 1: no hay reproducción |
| `ventana` | `{ "inicio_s": 0, "fin_s": duracion_s }`: la sesión completa |
| `tiempo_respuesta_s` | de «¡Vamos!» a «Listo», como hoy |

En el JSON se agregan dos claves propias:

```json
{ "app": "tet", "ejemplo": false }
```

`app` permite que los scripts distingan los archivos de las dos apps. **Pendiente:**
`corregir_tet.py` rehace la sincronización a partir de los destellos y no tiene sentido sobre un
archivo de TET; debe saltarse los JSON con `"app": "tet"` (se hace en la fase 5).

### 10.2 Tiempo LSL

```
t_lsl = inicio_lsl_s + t · escala        escala = (fin_lsl_s − inicio_lsl_s) / duracion_s
```

Con la duración que da la propia grabación, `escala` vale exactamente 1 y el paso es un simple
desfase. Solo deja de valer 1 si el investigador corrigió la duración a mano en `tet-lab`.

El bloque `sincronizacion` del JSON conserva la forma que ya tiene (§16.6 de SPEC-tet-video.md):

```json
"sincronizacion": {
  "video_s": 0.0,
  "lsl_s": 1532.400,
  "modelo": "lineal",
  "puntos": [{ "video_s": 0.0, "lsl_s": 1532.400 }, { "video_s": 1200.0, "lsl_s": 2732.400 }],
  "ritmo_por_tramo": [1.0],
  "dif_intervalo_max_s": 0.0,
  "residuo_recta_max_ms": 0.0
}
```

Sin tiempo LSL (sesión de ejemplo), `lsl_s` es `null` y la columna `tiempo_lsl_s` queda vacía.

## 11. Pantalla final

La misma de TET-Kid (§11 de su SPEC), con tres cambios:

- Las miniaturas se dibujan sobre el eje de la sesión, con los marcadores debajo.
- La tabla del investigador no muestra «saltos en el video»; en su lugar, «trazos».
- Un botón por archivo (no hay «Descargar todos») y «Compartir» envía solo los 3 CSV, como hoy.

## 12. Almacenamiento

El de `core/storage.ts`, sin cambios: misma base de IndexedDB (`tet-video`, nombre histórico),
upsert por `id = inicio + participante` al terminar la práctica y cada dimensión, tabla de
sesiones guardadas, descargas y ZIP de todas las sesiones.

## 13. Casos límite que deben funcionar

- Sesión de 2 minutos y sesión de 60 minutos: la escala del eje se adapta y el buffer no se
  desborda.
- Sesión sin marcadores: el eje queda solo con la escala de minutos.
- 20 marcadores apretados: se dibujan todos, con las etiquetas que quepan.
- El niño dibuja de derecha a izquierda, o empieza por la mitad: el trazo se graba igual.
- El niño levanta el dedo a mitad del eje y sigue más allá: queda un hueco, se ve, y «Listo» avisa.
- «Deshacer» sin ningún trazo: no hace nada y el botón está deshabilitado.
- La tablet se bloquea o la app pasa a segundo plano a mitad de una dimensión: al volver, el trazo
  sigue ahí y el wake lock se vuelve a pedir.
- Archivo de configuración de TET-Kid o de otra versión: se rechaza con un mensaje claro.

## 14. Criterios de aceptación

1. Con un archivo de `tet-lab` de una captura real, la sesión completa se traza y los 4 archivos
   salen bien formados.
2. `tiempo_lsl_s` del primer y del último punto coinciden con `inicio_lsl_s` y `fin_lsl_s` del
   archivo, con menos de 1 ms de diferencia.
3. `xdf_a_bids.py` cruza las trazas de TET con la grabación sin cambios en el script.
4. Una sesión de 60 minutos se traza de un tirón en la Galaxy Tab S6 Lite sin tirones visibles.
5. Las 258 pruebas de TET-Kid siguen verdes; las nuevas cubren `axis.ts`, `practice.ts` y
   `trace/recorder.ts`.

## 15. Fuera de alcance (por ahora)

- Acercar y desplazar el eje (decidido: toda la sesión cabe en una pantalla).
- Ver las dimensiones anteriores mientras se traza.
- Recibir la configuración por red: llega en un archivo.
- Editar las dimensiones en la tablet: las manda `tet-lab`.

## 16. Fases de trabajo

Las del plan, de la 2 en adelante (la 1, la reorganización en `tet-app/`, ya está hecha):

| Fase | Qué se hace | Cómo se revisa |
|---|---|---|
| **2** | `axis.ts`, `trace/recorder.ts` y `practice.ts`: lógica pura, sin DOM, y el lienzo de `trace/render.ts` | Pruebas nuevas en Vitest |
| **3** | Pantallas: inicio, instrucciones, práctica, dimensión por dimensión y final, con la exportación y el IndexedDB de siempre | Prueba en la tablet, con dedos |
| **4** | Lectura y validación del archivo de configuración, marcadores en el eje y paso a tiempo LSL | Una sesión completa de prueba |

Al final de cada fase: pruebas, build, resumen y **detenerse a esperar la revisión**.
