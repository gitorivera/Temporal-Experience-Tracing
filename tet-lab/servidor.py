#!/usr/bin/env python3
"""Servidor local de tet-lab (SPEC-tet-lab §2 y §4).

Sirve la página de `web/` y una API JSON en `http://127.0.0.1:8765`. **No escucha en la red**:
solo en la interfaz local, porque maneja datos de menores. Tampoco hay cuentas: lo que protege
los datos es que no salen del computador.

Uso (dentro de tet-lab/):
    python servidor.py              # abre el navegador en http://127.0.0.1:8765
    python servidor.py --puerto 9000 --no-abrir

Aquí solo está el enrutado: las cuentas las hacen `almacen.py`, `capturas.py`, `config_tet.py`,
`lsl.py`, `marcadores.py` y `tareas.py`, que se prueban sin servidor. La grabación en curso y las
tareas lanzadas viven en este proceso, así que cerrar el navegador no las interrumpe (SPEC §9).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

AQUI = Path(__file__).resolve().parent
if str(AQUI) not in sys.path:
    sys.path.insert(0, str(AQUI))

import capturas as cap  # noqa: E402
import config_tet as ct  # noqa: E402
import lsl  # noqa: E402
import marcadores as mk  # noqa: E402
import quest_videos as qv  # noqa: E402
import tablet_videos as tv  # noqa: E402
import tareas as tr  # noqa: E402
from almacen import Almacen, ErrorDatos  # noqa: E402

WEB = AQUI / "web"
PUERTO = 8765
# Sube de uno cada vez que la página empieza a necesitar algo que el servidor no tenía (una ruta
# nueva de la API, un campo nuevo). `web/app.js` tiene el mismo número y, si no coinciden, la
# página avisa de que hay que cerrar y volver a abrir `servidor.py`.
VERSION_API = 5
# Solo se sirven estos archivos de web/: nada de recorrer carpetas.
ESTATICOS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/estilo.css": ("estilo.css", "text/css; charset=utf-8"),
}
# Nombres de equipo que se admiten en la cabecera Host (evita que otro sitio hable con la API).
HOSTS = ("127.0.0.1", "localhost", "[::1]")

# Estado vivo del proceso: la grabación en curso y las tareas lanzadas.
GRABACION: lsl.Grabacion | None = None
GRABACION_CARPETA: Path | None = None
TAREAS = tr.Tareas()


class ErrorApi(Exception):
    """Lo que pidió la página no se puede hacer; el mensaje va a la pantalla."""


# ---------------------------------------------------------------------------------------------
# La API


def _dentro(ruta: Path, sourcedata: Path | None) -> bool:
    """Todo lo que se toca tiene que estar bajo el Study Root."""
    if sourcedata is None:
        return False
    try:
        return ruta.resolve().is_relative_to(Path(sourcedata).resolve())
    except OSError:
        return False


def _carpeta_de(cuerpo: dict[str, Any], al: Almacen) -> Path:
    """Carpeta de una captura, comprobando que esté dentro del Study Root."""
    sourcedata = al.sourcedata()
    if sourcedata is None:
        raise ErrorApi("Falta el Study Root en los ajustes.")
    ruta = Path(str(cuerpo.get("carpeta", ""))).resolve()
    if not _dentro(ruta, sourcedata):
        raise ErrorApi("Esa carpeta no está dentro del Study Root.")
    return ruta


def _captura_de(cuerpo: dict[str, Any], al: Almacen) -> tuple[Path, cap.Captura]:
    carpeta = _carpeta_de(cuerpo, al)
    captura = cap.leer(carpeta)
    if captura is None:
        raise ErrorApi(f"No hay ninguna captura preparada en {carpeta}.")
    return carpeta, captura


def estado_grabacion() -> dict[str, Any]:
    """Lo que la página necesita saber de la grabación, también al volver a abrirla (SPEC §9)."""
    if GRABACION is None:
        return {"hay": False, "pylsl": lsl.hay_pylsl()}
    return {"hay": True, "carpeta": str(GRABACION_CARPETA or ""), "pylsl": lsl.hay_pylsl(), **GRABACION.estado()}


def api_datos(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    ajustes = al.ajustes()
    sourcedata = al.sourcedata()
    avisos: list[str] = []
    if sourcedata is None:
        avisos.append("Falta el Study Root: dilo en Ajustes para poder preparar capturas.")
    elif not Path(sourcedata).exists():
        avisos.append(f"El Study Root no existe todavía: {sourcedata}")
    if not ajustes["labrecorder_cli"].strip():
        avisos.append("Falta la ruta de LabRecorderCLI: hace falta para grabar.")
    elif not Path(ajustes["labrecorder_cli"]).is_file():
        avisos.append(f"No está LabRecorderCLI en {ajustes['labrecorder_cli']}.")
    if not lsl.hay_pylsl():
        avisos.append(f"Sin pylsl no se ven los streams ni el reloj de LSL ({lsl.ERROR_PYLSL}). «pip install pylsl».")
    return {
        "version_api": VERSION_API,
        "ajustes": ajustes,
        "sourcedata": str(sourcedata) if sourcedata else "",
        "raiz_bids": str(al.raiz_bids() or ""),
        "participantes": al.participantes(),
        "dimensiones": al.dimensiones(),
        "capturas": cap.listar(sourcedata),
        "grabacion": estado_grabacion(),
        "avisos": avisos,
    }


def api_ajustes(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    al.guardar_ajustes(cuerpo.get("ajustes") or {})
    return api_datos({}, al)


def api_elegir(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Abre el cuadro de diálogo del sistema y devuelve la ruta elegida («» si se cancela).

    El diálogo corre en otro proceso (`dialogo.py`): Tk no funciona bien en los hilos del
    servidor. Solo sirve en el computador donde corre tet-lab, que es el único que lo usa.
    """
    que = "carpeta" if cuerpo.get("que") == "carpeta" else "archivo"
    orden = [sys.executable, str(AQUI / "dialogo.py"), que,
             "--titulo", str(cuerpo.get("titulo") or "Elegir")]
    desde = str(cuerpo.get("desde") or "").strip()
    if desde:
        # Si lo que hay escrito es un archivo, se abre en su carpeta.
        ruta = Path(desde)
        orden += ["--desde", str(ruta.parent if ruta.suffix else ruta)]
    if cuerpo.get("filtro"):
        orden += ["--filtro", str(cuerpo["filtro"])]
    try:
        r = subprocess.run(orden, capture_output=True, text=True, encoding="utf-8", errors="replace")
    except OSError as e:
        raise ErrorApi(f"No se pudo abrir el cuadro de diálogo: {e}") from e
    if r.returncode != 0:
        detalle = (r.stderr or "").strip().splitlines()
        raise ErrorApi(f"No se pudo abrir el cuadro de diálogo: {detalle[-1] if detalle else 'falló tkinter'}")
    return {"ruta": (r.stdout or "").strip()}


def api_tablet_detectar(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """`adb devices -l` y, si hay una sola tablet (o se dice cuál), comprueba que responde.

    Es lo que hay detrás del botón «Detectar» de Ajustes: devuelve la lista de aparatos tal como
    los ve ADB y, cuando se puede hablar con uno, su modelo y el espacio libre, que es la prueba
    de que la comunicación funciona de verdad. Nunca lanza: lo que salió mal va en «problema»,
    con lo que hay que hacer.
    """
    serie = str(cuerpo.get("serie") or al.ajustes()["tablet_serie"]).strip()
    try:
        adb = qv.buscar_adb()
    except qv.ErrorAparato as e:
        return {"aparatos": [], "problema": str(e)}

    code, salida = qv.runner_real(adb)(["devices", "-l"])
    aviso = qv.aviso_version(salida)
    if aviso:
        return {"adb": adb, "aparatos": [], "problema": aviso}
    if code != 0:
        return {"adb": adb, "aparatos": [], "problema": f"adb falló: {salida.strip()}"}

    aparatos = []
    for linea in salida.splitlines():
        partes = linea.split()
        if len(partes) < 2 or partes[0] == "List" or linea.startswith("*"):
            continue
        extra = {p.split(":", 1)[0]: p.split(":", 1)[1] for p in partes[2:] if ":" in p}
        aparatos.append({
            "serie": partes[0],
            "estado": partes[1],
            "modelo": (extra.get("model") or "").replace("_", " "),
        })

    if not aparatos:
        return {"adb": adb, "aparatos": [], "problema": f"No hay ninguna tablet conectada. {tv.TABLET.conectar}"}

    elegido = next((a for a in aparatos if a["serie"] == serie), None)
    if elegido is None and len(aparatos) == 1:
        elegido = aparatos[0]
    if elegido is None:
        return {"adb": adb, "aparatos": aparatos,
                "problema": "Hay varios aparatos conectados: elige cuál es la tablet."}

    if elegido["estado"] == "unauthorized":
        return {"adb": adb, "aparatos": aparatos, "serie": elegido["serie"],
                "problema": f"La tablet {elegido['serie']} no ha autorizado este PC: {tv.TABLET.autorizar}"}
    if elegido["estado"] != "device":
        return {"adb": adb, "aparatos": aparatos, "serie": elegido["serie"],
                "problema": f"La tablet está en estado «{elegido['estado']}». Desconecta y vuelve a conectar el cable."}

    # Hasta aquí ADB la ve; ahora se le habla, que es lo que de verdad importa.
    aparato = qv.Aparato(qv.runner_real(adb, elegido["serie"]), tv.TABLET)
    libre = aparato.libre()
    detalle = elegido["modelo"] or elegido["serie"]
    if libre:
        detalle += f" · {libre}"
    code, juego = aparato.run(["shell", f"ls -d /sdcard/Android/data/{tv.PAQUETE} 2>/dev/null"])
    if code == 0 and tv.PAQUETE in juego:
        detalle += " · ColorQuest instalado"
    return {"adb": adb, "aparatos": aparatos, "serie": elegido["serie"], "ok": True, "detalle": detalle}


def api_participante(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    try:
        p = al.guardar_participante(cuerpo.get("participante") or {})
    except ErrorDatos as e:
        raise ErrorApi(str(e)) from e
    salida = api_datos({}, al)
    salida["participante"] = p
    return salida


def api_dimensiones(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    try:
        al.guardar_dimensiones(cuerpo.get("dimensiones"))
    except ErrorDatos as e:
        raise ErrorApi(str(e)) from e
    return api_datos({}, al)


def api_vista_previa(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    datos = dict(cuerpo)
    datos.setdefault("task", al.ajustes()["task"])
    return cap.vista_previa(al.sourcedata(), datos)


def api_crear_captura(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    sourcedata = al.sourcedata()
    if sourcedata is None:
        raise ErrorApi("Falta el Study Root en los ajustes.")
    datos = dict(cuerpo)
    datos.setdefault("task", al.ajustes()["task"])
    try:
        c = cap.crear(sourcedata, datos)
    except cap.ErrorCaptura as e:
        raise ErrorApi(str(e)) from e
    salida = c.a_dict()
    salida["carpeta"] = str(c.carpeta(sourcedata))
    return salida


# -- LSL y la grabación (SPEC-tet-lab §5.3, §5.4 y §6) ----------------------------------------


def api_streams(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Los streams que se ven ahora mismo; faltar no impide grabar, solo se avisa."""
    modalidad = str(cuerpo.get("modalidad", "eeg"))
    try:
        vistos = lsl.streams_visibles(float(cuerpo.get("espera", 0.6)))
    except lsl.ErrorLsl as e:
        return {"streams": [], "esperados": lsl.esperados(modalidad), "faltan": [], "error": str(e)}
    return {"streams": vistos, **lsl.revisar(vistos, modalidad), "error": ""}


def api_grabar(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    global GRABACION, GRABACION_CARPETA
    if GRABACION is not None and GRABACION.viva:
        raise ErrorApi("Ya hay una grabación andando; párala antes de empezar otra.")
    carpeta, captura = _captura_de(cuerpo, al)
    sourcedata = al.sourcedata()
    archivo = captura.ruta_xdf(sourcedata)  # type: ignore[arg-type]
    g = lsl.Grabacion(al.ajustes()["labrecorder_cli"], archivo, lsl.consultas(captura.modalidad))
    try:
        g.empezar()
    except lsl.ErrorLsl as e:
        raise ErrorApi(str(e)) from e
    GRABACION, GRABACION_CARPETA = g, carpeta
    captura.inicio_lsl_s = g.inicio_lsl_s
    captura.fin_lsl_s = None
    captura.anotar("grabacion", f"Empezó la grabación de {archivo.name}.")
    captura.guardar(sourcedata)  # type: ignore[arg-type]
    return estado_grabacion()


def api_parar(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    global GRABACION
    g = GRABACION
    if g is None:
        raise ErrorApi("No hay ninguna grabación que parar.")
    g.parar()
    sourcedata = al.sourcedata()
    if GRABACION_CARPETA is not None and sourcedata is not None:
        captura = cap.leer(GRABACION_CARPETA)
        if captura is not None:
            captura.inicio_lsl_s = g.inicio_lsl_s
            captura.fin_lsl_s = g.fin_lsl_s
            dur = captura.duracion_s()
            captura.anotar("grabacion", f"Paró la grabación; duró {dur if dur is not None else '?'} s.")
            captura.guardar(sourcedata)
    return estado_grabacion()


def api_marcadores(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Propone los marcadores del eje con lo que dejó el juego (SPEC-tet-lab §7)."""
    carpeta, captura = _captura_de(cuerpo, al)
    inicio = cuerpo.get("inicio_lsl_s")
    inicio = float(inicio) if inicio not in (None, "") else captura.inicio_lsl_s
    duracion = cuerpo.get("duracion_s")
    duracion = float(duracion) if duracion not in (None, "") else captura.duracion_s()
    maximo = cuerpo.get("maximo")
    return mk.de_la_captura(carpeta, inicio, duracion, int(maximo) if maximo not in (None, "") else 0)


def api_config_tet(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    carpeta, captura = _captura_de(cuerpo, al)
    # El investigador puede corregir la duración y los tiempos de LSL a mano.
    for campo in ("inicio_lsl_s", "fin_lsl_s"):
        if cuerpo.get(campo) not in (None, ""):
            setattr(captura, campo, float(cuerpo[campo]))
    if cuerpo.get("practica") is not None:
        captura.practica = bool(cuerpo["practica"])
    if cuerpo.get("orden_aleatorio") is not None:
        captura.orden_aleatorio = bool(cuerpo["orden_aleatorio"])
    duracion = cuerpo.get("duracion_s")
    resolucion = cuerpo.get("resolucion_s")
    armado = ct.preparar(
        captura,
        marcadores=cuerpo.get("marcadores"),
        duracion_s=float(duracion) if duracion not in (None, "") else None,
        resolucion_s=float(resolucion) if resolucion not in (None, "") else None,
    )
    if armado["errores"]:
        return {"ruta": "", **armado}
    ruta = ct.escribir(carpeta, armado["config"])
    captura.anotar("config", f"Archivo de configuración escrito: {ruta.name}")
    sourcedata = al.sourcedata()
    if sourcedata is not None:
        captura.guardar(sourcedata)
    return {"ruta": str(ruta), **armado}


def api_trazas(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Trae de la tablet los archivos que dejó la app de TET y los pone en `traces/`."""
    carpeta, captura = _captura_de(cuerpo, al)
    ajustes = al.ajustes()
    try:
        r = ct.traer_de_tablet(captura, carpeta, origen=ajustes["tablet_destino"],
                               serie=ajustes["tablet_serie"])
    except ct.ErrorConfig as e:
        raise ErrorApi(str(e)) from e
    captura.anotar("trazas", f"Trazas de TET copiadas: {', '.join(r['archivos'])}")
    sourcedata = al.sourcedata()
    if sourcedata is not None:
        captura.guardar(sourcedata)
    return r


def api_tablet(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    ruta = Path(str(cuerpo.get("ruta", "")))
    sourcedata = al.sourcedata()
    if not _dentro(ruta, sourcedata):
        raise ErrorApi("Ese archivo no está dentro del Study Root.")
    ajustes = al.ajustes()
    try:
        remoto = ct.enviar_a_tablet(ruta, serie=ajustes["tablet_serie"], destino=ajustes["tablet_destino"])
    except ct.ErrorConfig as e:
        raise ErrorApi(str(e)) from e
    captura = cap.leer(ruta.parent)
    if captura is not None and sourcedata is not None:
        captura.anotar("tablet", f"Copiado a la tablet: {remoto}")
        captura.guardar(sourcedata)
    return {"remoto": remoto, "mensaje": f"Copiado a la tablet en {remoto}."}


def api_tarea(cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Lanza un paso de los que tardan: traer el video o revisar la integridad (§5.5)."""
    carpeta, captura = _captura_de(cuerpo, al)
    tipo = str(cuerpo.get("tipo", ""))
    serie = al.ajustes()["tablet_serie"] if captura.acq == "tablet" else ""
    if tipo == "integridad":
        tarea = TAREAS.lanzar(tipo, lambda log: tr.integridad(carpeta, log))
    elif tipo == "video":
        tarea = TAREAS.lanzar(tipo, lambda log: tr.traer_video(carpeta, captura.acq, log, serie=serie))
    else:
        raise ErrorApi(f"No existe el paso «{tipo}».")
    captura.anotar(tipo, f"Lanzado el paso «{tipo}».")
    sourcedata = al.sourcedata()
    if sourcedata is not None:
        captura.guardar(sourcedata)
    return tarea.estado()


RUTAS = {
    "/api/datos": api_datos,
    "/api/ajustes": api_ajustes,
    "/api/elegir": api_elegir,
    "/api/tablet/detectar": api_tablet_detectar,
    "/api/participante": api_participante,
    "/api/dimensiones": api_dimensiones,
    "/api/captura/vista": api_vista_previa,
    "/api/captura/crear": api_crear_captura,
    "/api/captura/config": api_config_tet,
    "/api/captura/tablet": api_tablet,
    "/api/captura/trazas": api_trazas,
    "/api/lsl/streams": api_streams,
    "/api/captura/grabar": api_grabar,
    "/api/captura/parar": api_parar,
    "/api/captura/marcadores": api_marcadores,
    "/api/captura/tarea": api_tarea,
}


def procesar(ruta: str, cuerpo: dict[str, Any], al: Almacen) -> dict[str, Any]:
    """Atiende una llamada de la API. ErrorApi si la ruta no existe o los datos no sirven."""
    fn = RUTAS.get(ruta)
    if fn is None:
        raise ErrorApi(f"No existe {ruta}.")
    return fn(cuerpo or {}, al)


# ---------------------------------------------------------------------------------------------
# HTTP


class Manejador(BaseHTTPRequestHandler):
    server_version = "tet-lab"
    sys_version = ""
    almacen = Almacen()

    # -- utilidades -----------------------------------------------------------------------
    def log_message(self, formato: str, *args: Any) -> None:  # noqa: A003
        # Una línea por petición, sin la fecha completa de BaseHTTPRequestHandler. Va al stderr
        # de verdad: mientras una tarea corre, sys.stderr está desviado a su bitácora, y el
        # registro del servidor no tiene por qué salir ahí (tareas.py).
        sys.__stderr__.write(f"  {self.address_string()} {formato % args}\n")

    def _local(self) -> bool:
        """Solo se atiende al propio computador (SPEC-tet-lab §2)."""
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            return False
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in HOSTS or host == ""

    def _responder(self, codigo: int, cuerpo: bytes, tipo: str) -> None:
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(cuerpo)

    def _json(self, codigo: int, datos: dict[str, Any]) -> None:
        self._responder(codigo, json.dumps(datos, ensure_ascii=False).encode("utf-8"),
                        "application/json; charset=utf-8")

    # -- rutas ----------------------------------------------------------------------------
    def do_GET(self) -> None:  # noqa: N802
        if not self._local():
            self._json(403, {"error": "tet-lab solo atiende al propio computador."})
            return
        partes = urlparse(self.path)
        consulta = parse_qs(partes.query)
        if partes.path == "/api/datos":
            self._json(200, procesar("/api/datos", {}, self.almacen))
            return
        if partes.path == "/api/grabacion":
            self._json(200, estado_grabacion())
            return
        if partes.path == "/api/tarea":
            tarea = TAREAS.ver(consulta.get("id", [""])[0])
            if tarea is None:
                self._json(404, {"error": "Esa tarea no existe."})
            else:
                self._json(200, tarea.estado())
            return
        if partes.path == "/api/archivo":
            self._archivo(consulta.get("ruta", [""])[0])
            return
        estatico = ESTATICOS.get(partes.path)
        if estatico is None:
            self._json(404, {"error": f"No existe {partes.path}."})
            return
        nombre, tipo = estatico
        try:
            self._responder(200, (WEB / nombre).read_bytes(), tipo)
        except OSError:
            self._json(500, {"error": f"Falta el archivo web/{nombre}."})

    def do_POST(self) -> None:  # noqa: N802
        if not self._local():
            self._json(403, {"error": "tet-lab solo atiende al propio computador."})
            return
        largo = int(self.headers.get("Content-Length") or 0)
        try:
            cuerpo = json.loads(self.rfile.read(largo) or b"{}")
        except json.JSONDecodeError:
            self._json(400, {"error": "El cuerpo de la petición no es JSON."})
            return
        try:
            self._json(200, procesar(urlparse(self.path).path, cuerpo, self.almacen))
        except ErrorApi as e:
            self._json(400, {"error": str(e)})
        except Exception as e:  # noqa: BLE001 - la página muestra el error en vez de quedarse colgada
            self.log_message("error en %s: %s", self.path, e)
            self._json(500, {"error": f"{type(e).__name__}: {e}"})

    def _archivo(self, ruta_texto: str) -> None:
        """Descarga un archivo de la captura (el JSON de configuración) desde la página."""
        sourcedata = self.almacen.sourcedata()
        ruta = Path(ruta_texto)
        if not ruta_texto or not _dentro(ruta, sourcedata) or not ruta.is_file():
            self._json(404, {"error": "Ese archivo no está en el Study Root."})
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{ruta.name}"')
        datos = ruta.read_bytes()
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Servidor local de tet-lab (participantes, capturas y el archivo de TET).")
    p.add_argument("--puerto", type=int, default=PUERTO)
    p.add_argument("--datos", type=Path, help="carpeta de los datos (por defecto, tet-lab/datos)")
    p.add_argument("--no-abrir", action="store_true", help="no abrir el navegador")
    args = p.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    if args.datos:
        Manejador.almacen = Almacen(args.datos)
    url = f"http://127.0.0.1:{args.puerto}"
    servidor = ThreadingHTTPServer(("127.0.0.1", args.puerto), Manejador)
    print(f"tet-lab en {url}  (Ctrl+C para parar)")
    if not args.no_abrir:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nParado.")
    finally:
        if GRABACION is not None and GRABACION.viva:
            print("Ojo: la grabación seguía andando; se para al cerrar.")
            GRABACION.parar()
        servidor.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
