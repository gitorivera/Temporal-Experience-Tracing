# tet-lab — la app del investigador

Corre en el **computador de la captura** y hace lo que hoy se hace a mano: nombrar bien los
archivos, preparar la carpeta BIDS, escribir el archivo de configuración que se lleva a la tablet
y (desde la fase 6) lanzar y parar LabRecorder. La especificación está en
[SPEC-tet-lab.md](../SPEC-tet-lab.md).

Es una página local servida por Python: **no escucha en la red**, solo en `127.0.0.1`, porque
maneja datos de menores.

## Cómo se abre

```bash
cd tet-lab
python servidor.py                 # abre el navegador en http://127.0.0.1:8765
python servidor.py --puerto 9000 --no-abrir
```

No hay que instalar nada propio: usa la biblioteca estándar de Python 3 y los scripts que ya
están en `tet-app/scripts/` (los importa, no los copia). Hacen falta `pyxdf` y `numpy` para leer
el XDF —igual que para los scripts— y `pylsl` para ver los streams y leer el reloj de LSL; sin
`pylsl` todo lo demás sigue funcionando, pero los tiempos hay que escribirlos a mano.

La primera vez, en **Ajustes**: el *Study Root* (la carpeta `sourcedata` del conjunto BIDS, la
misma que usa LabRecorder). La ruta de `LabRecorderCLI.exe` ya viene puesta —la del PC de la
captura— y se puede cambiar ahí mismo. Las dos tienen un botón **Buscar…** que abre el cuadro de
diálogo de Windows (`dialogo.py`, en otro proceso, porque Tk no va bien en los hilos del
servidor); también se pueden pegar a mano, y si se pegan desde el Explorador con «Copiar como
ruta de acceso», las comillas se quitan solas. Después hay que pulsar **Guardar**.

> Si la página avisa de que **el servidor es de otra versión**, ciérralo en su terminal (Ctrl+C) y
> vuelve a abrirlo: quedó corriendo uno anterior y lo nuevo de la página no existe todavía ahí.
> `VERSION_API` en `servidor.py` y en `web/app.js` es lo que se compara.

La **serie de la tablet** tiene un botón **Detectar**: corre `adb devices -l`, y si hay una sola
tablet (o ya está dicha la serie) le habla de verdad —modelo, espacio libre y si ColorQuest está
instalado—, que es la prueba de que la comunicación funciona. Si no está autorizada, si no hay
ninguna o si hay varias, lo dice con lo que hay que hacer; con varias, cada una sale como un
botón para elegirla. La serie queda escrita en el campo, pero hay que pulsar **Guardar**.

El botón **Buscar el stream del juego** está en dos sitios —en «Streams que se ven ahora» de Nueva
captura, donde además refresca la lista, y en el paso **3 · Archivo para la tablet**—: busca
`JuegoEventos` y dice si el juego está publicando. Con verlo basta: no espera a que llegue ninguna
muestra, porque el juego solo manda cuando pasa algo en la partida.

## Qué hay hecho (fases 5 y 6)

- **Participantes:** código, número BIDS (`sub-001`, se asigna solo), orden, *awareness*, edad y
  notas. No se borran: se archivan. Al guardar, se actualizan `order` y `awareness` en
  `participants.tsv` del conjunto, sin tocar las demás columnas. El participante **no guarda
  condición**: la de cada captura sale de su `acq-` (`quest` → `RM`, `tablet` → `Tablet`) y es la
  que llevan los archivos de TET (columna `condicion` y nombre `TET_P01_RM_…`); el `orden` dice
  cuál le toca en cada sesión.
- **Dimensiones:** las plantillas que se eligen en cada captura; vienen las cuatro de siempre.
- **Ficha del participante en Nueva captura:** al elegirlo se ve su `sub-`, su orden (y qué
  significa), si está advertido y las capturas que ya tiene (`ses-`, `run-`, `acq-`, modalidad y
  si ya hay XDF). El orden deja elegida la condición que toca y avisa —sin impedir nada— cuando
  la elegida no es esa.
- **Traer las trazas de la tablet:** en el paso 4 del panel, copia a `traces/` de la captura los
  archivos que exportó la app de TET (los `TET_{participante}_{condicion}_…` de la carpeta de
  descargas de la tablet), que es lo que después leen `integridad.py` y `xdf_a_bids.py`.
- **Nueva captura:** compone el nombre BIDS completo con las mismas reglas que lee
  `xdf_a_bids.py`, enseña la carpeta que va a quedar, avisa si ya existe (nunca sobrescribe) y
  dice qué `run-` está libre. Al crearla deja la carpeta y un `captura.json` con la bitácora.
- **Archivo para la tablet:** escribe el JSON que describe [SPEC-tet.md §6](../SPEC-tet.md) en la
  carpeta de la captura, con la duración, la resolución sugerida (1 s, o 5 s y 10 s en sesiones
  largas) y los marcadores del eje. Se copia a la tablet con ADB o se descarga desde la página.

- **Grabación:** «Empezar» lanza LabRecorderCLI con el nombre ya compuesto y las consultas de los
  streams que toca (`name='JuegoEventos'` y, con gorro, `type='EEG'`); mientras graba se ven el
  tiempo, el tamaño del archivo y lo que dice la CLI. «Parar» le manda un Enter y guarda en la
  captura el instante de LSL en que empezó y terminó: de ahí salen `inicio_lsl_s` y `fin_lsl_s`
  del archivo de TET, sin destellos. Los streams que se ven ahora mismo se refrescan cada 2 s; si
  falta alguno se avisa en rojo y «Empezar» pide una confirmación extra, pero se puede grabar.
- **Marcadores del eje:** salen del stream `JuegoEventos` del XDF o, si no está, del NDJSON del
  juego; se filtran como los que ve el niño en TET-Kid (combos de 3, premios e inicios), se
  traducen a algo legible («inicio nivel 2» → «Nivel 2»), se juntan los que caen a menos de un
  segundo (el combo y su premio) y se puede pedir un máximo repartido por el eje. Cada uno se
  edita o se quita a mano.
- **Al terminar:** traer el video y el NDJSON del visor o de la tablet y correr `integridad.py`,
  cada uno en segundo plano y con su informe a la vista.

**Falta comprobar con el binario de verdad** cómo se invoca LabRecorderCLI y cómo se le pide
parar: está aislado en `lsl.py` (SPEC-tet-lab §6), probado con un LabRecorderCLI de mentira.

## Los archivos

```
servidor.py     el servidor local y las rutas de la API (solo enruta)
almacen.py      participantes, dimensiones, ajustes y participants.tsv
capturas.py     el nombre BIDS, la carpeta y la bitácora de cada captura
lsl.py          los streams que se ven y LabRecorderCLI (empezar, parar, reloj)
marcadores.py   del XDF o del NDJSON del juego a los marcadores del eje
config_tet.py   el archivo de configuración de la tablet y su copia por ADB
tareas.py       los pasos que tardan (video, integridad), en segundo plano
datos/          participantes.json, dimensiones.json y ajustes.json (no van al repositorio)
web/            index.html, app.js y estilo.css
test_*.py       las pruebas
```

`almacen.py` y `tareas.py` no están en la estructura del SPEC: son la parte de `datos/` que lee y
escribe los tres archivos y la parte del servidor que no puede ser síncrona, separadas para poder
probarlas.

## Pruebas

```bash
cd tet-lab
python -m unittest discover -s . -p "test_*.py"
```
