#!/usr/bin/env python3
"""Los pasos de «al terminar» que tardan (SPEC-tet-lab §5.5), en segundo plano.

Traer el video del visor o de la tablet puede tardar minutos y `integridad.py` abre el video
entero: si se hicieran dentro de la petición, el navegador se quedaría esperando. Cada paso se
lanza como una **tarea** con su bitácora, que la página va leyendo; si falla, el mensaje queda
ahí y el paso se puede repetir solo.

No está en la estructura del SPEC: es la parte del servidor que no puede ser síncrona, separada
para poder probarla sin HTTP.
"""
from __future__ import annotations

import contextlib
import io
import itertools
import sys
import threading
from pathlib import Path
from typing import Any, Callable

SCRIPTS = Path(__file__).resolve().parent.parent / "tet-app" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import integridad as ig  # noqa: E402
import quest_videos as qv  # noqa: E402
import tablet_videos as tv  # noqa: E402

Log = Callable[[str], None]


class Tarea:
    """Un paso andando o terminado, con lo que ha ido diciendo."""

    def __init__(self, ident: str, tipo: str):
        self.id = ident
        self.tipo = tipo
        self.lineas: list[str] = []
        self.viva = True
        self.resultado: dict[str, Any] | None = None
        self.error: str | None = None

    def anotar(self, texto: str) -> None:
        for linea in str(texto).splitlines():
            self.lineas.append(linea)

    def estado(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "tipo": self.tipo,
            "viva": self.viva,
            "lineas": self.lineas[-200:],
            "resultado": self.resultado,
            "error": self.error,
        }


class Tareas:
    """Las tareas lanzadas en esta sesión de tet-lab, por su número."""

    def __init__(self) -> None:
        self._tareas: dict[str, Tarea] = {}
        self._numero = itertools.count(1)
        self._lock = threading.Lock()

    def lanzar(self, tipo: str, fn: Callable[[Log], dict[str, Any]]) -> Tarea:
        with self._lock:
            t = Tarea(str(next(self._numero)), tipo)
            self._tareas[t.id] = t

        def correr() -> None:
            try:
                t.resultado = fn(t.anotar)
            except Exception as e:  # noqa: BLE001 - el mensaje va a la pantalla
                t.error = f"{type(e).__name__}: {e}"
                t.anotar(t.error)
            finally:
                t.viva = False

        threading.Thread(target=correr, daemon=True).start()
        return t

    def ver(self, ident: str) -> Tarea | None:
        return self._tareas.get(str(ident))


class _Salida(io.TextIOBase):
    """Recoge lo que los scripts imprimen y lo manda a la bitácora de la tarea."""

    def __init__(self, log: Log):
        self.log = log
        self.resto = ""

    def write(self, texto: str) -> int:  # noqa: D102
        self.resto += texto
        while "\n" in self.resto:
            linea, self.resto = self.resto.split("\n", 1)
            self.log(linea)
        return len(texto)

    def flush(self) -> None:  # noqa: D102
        if self.resto:
            self.log(self.resto)
            self.resto = ""


@contextlib.contextmanager
def _capturando(log: Log):
    salida = _Salida(log)
    with contextlib.redirect_stdout(salida), contextlib.redirect_stderr(salida):
        try:
            yield
        finally:
            salida.flush()


# ---------------------------------------------------------------------------------------------
# Los pasos


def integridad(carpeta: Path, log: Log) -> dict[str, Any]:
    """`integridad.py` sobre la carpeta de la captura, con su informe a la vista (§5.5, paso 5)."""
    carpeta = Path(carpeta)
    log(f"Revisando {carpeta}…")
    inf = ig.revisar_carpeta(carpeta)
    texto = inf.texto()
    (carpeta / "integridad.txt").write_text(texto, encoding="utf-8")
    log(texto)
    log(f"Guardado en {carpeta / 'integridad.txt'}")
    return {"errores": inf.errores, "avisos": inf.avisos, "archivo": str(carpeta / "integridad.txt")}


def traer_video(carpeta: Path, acq: str, log: Log, serie: str = "", run: Any = None) -> dict[str, Any]:
    """`quest_videos.py sesion` o `tablet_videos.py sesion` (§5.5, paso 4).

    Trae el video y el NDJSON del aparato, deja la copia sin audio junto al XDF y corre
    `integridad.py` al final, que es lo que ya hacían esos scripts.
    """
    carpeta = Path(carpeta)
    modulo = tv if acq == "tablet" else qv
    aparato = "la tablet" if acq == "tablet" else "el visor"
    log(f"Trayendo el video y el NDJSON de {aparato}…")
    argv = ["sesion", str(carpeta)]
    if serie:
        argv += ["--serie", serie]
    with _capturando(log):
        codigo = modulo.main(argv, run)
    if codigo != 0:
        raise RuntimeError(f"El paso terminó con código {codigo}: mira la bitácora.")
    return {"codigo": codigo}
