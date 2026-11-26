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
misma que usa LabRecorder) y la ruta de `LabRecorderCLI.exe`.

## Qué hay hecho (fases 5 y 6)

- **Participantes:** código, número BIDS (`sub-001`, se asigna solo), condición, orden,
  *awareness*, edad y notas. No se borran: se archivan. Al guardar, se actualizan `order` y
  `awareness` en `participants.tsv` del conjunto, sin tocar las demás columnas.
- **Dimensiones:** las plantillas que se eligen en cada captura; vienen las cuatro de siempre.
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
