#!/usr/bin/env python3
"""Los streams de LSL y LabRecorderCLI (SPEC-tet-lab §6).

Aquí está **todo lo que depende de LSL**, para que el resto de tet-lab no dependa de ello:

- `streams_visibles()` dice qué hay en la red ahora mismo (`pylsl.resolve_streams`), para la
  pantalla de «Nueva captura».
- `Grabacion` lanza y para LabRecorderCLI, y guarda el instante del reloj de LSL en que empezó y
  terminó. De ahí salen `inicio_lsl_s` y `fin_lsl_s` del archivo de TET (SPEC-tet §10.2): como es
  tet-lab quien lanza la grabación, no hacen falta destellos.

`local_clock()` es el mismo reloj en el que pyxdf deja los marcadores del XDF (el del computador
que graba), así que restarlo da los segundos de la sesión.

**Ojo:** la forma de invocar la CLI (argumentos y cómo se le pide parar) está escrita con lo que
dice su documentación y falta comprobarla con el binario real; si cambia, solo cambia este
archivo (SPEC-tet-lab §6).
"""
from __future__ import annotations

import subprocess
import threading
from pathlib import Path
from typing import Any, Callable

# Stream de marcadores del juego (GAME-SPECS §4); ColorQuestMarkers se ignora.
STREAM_JUEGO = "JuegoEventos"
# Tipo del stream de EEG en las pasadas con gorro.
TIPO_EEG = "EEG"
# Cuánto se espera a que la CLI cierre el archivo antes de forzarla.
ESPERA_PARAR_S = 8.0

# pylsl solo hace falta para ver los streams y leer el reloj; sin él, tet-lab sigue funcionando
# (se graba igual, pero hay que escribir los tiempos a mano).
try:  # pragma: no cover - depende de la instalación
    import pylsl  # type: ignore

    ERROR_PYLSL: str | None = None
except Exception as e:  # pragma: no cover
    pylsl = None  # type: ignore
    ERROR_PYLSL = f"{type(e).__name__}: {e}"


class ErrorLsl(Exception):
    """Algo impide grabar; el mensaje dice qué hacer."""


def hay_pylsl() -> bool:
    return pylsl is not None


def local_clock() -> float | None:
    """Reloj de LSL de este computador; None si pylsl no está."""
    return float(pylsl.local_clock()) if pylsl is not None else None


def streams_visibles(espera: float = 1.0) -> list[dict[str, Any]]:
    """Lo que se ve ahora mismo en la red de LSL: nombre, tipo, canales y ritmo."""
    if pylsl is None:
        raise ErrorLsl(f"No se puede ver los streams: falta pylsl ({ERROR_PYLSL}). «pip install pylsl».")
    salida = []
    for info in pylsl.resolve_streams(wait_time=espera):
        salida.append({
            "nombre": info.name(),
            "tipo": info.type(),
            "canales": info.channel_count(),
            "ritmo": info.nominal_srate(),
            "equipo": info.hostname(),
        })
    salida.sort(key=lambda s: s["nombre"].lower())
    return salida


def esperados(modalidad: str) -> list[dict[str, str]]:
    """Streams que debería haber: el del juego y, con gorro, el de EEG (SPEC-tet-lab §6)."""
    lista = [{"etiqueta": STREAM_JUEGO, "consulta": f"name='{STREAM_JUEGO}'", "clase": "nombre"}]
    if modalidad == "eeg":
        lista.append({"etiqueta": f"EEG (tipo {TIPO_EEG})", "consulta": f"type='{TIPO_EEG}'", "clase": "tipo"})
    return lista


def revisar(vistos: list[dict[str, Any]], modalidad: str) -> dict[str, Any]:
    """Cuáles de los esperados están y cuáles no. Faltar no impide grabar: solo se avisa."""
    salida = []
    for e in esperados(modalidad):
        if e["clase"] == "nombre":
            hay = any(s["nombre"] == STREAM_JUEGO for s in vistos)
        else:
            hay = any((s["tipo"] or "").upper() == TIPO_EEG for s in vistos)
        salida.append({**e, "hay": hay})
    return {"esperados": salida, "faltan": [e["etiqueta"] for e in salida if not e["hay"]]}


def consultas(modalidad: str) -> list[str]:
    """Las consultas de streams que se le pasan a LabRecorderCLI."""
    return [e["consulta"] for e in esperados(modalidad)]


def comando(exe: str, archivo: Path, consultas_streams: list[str]) -> list[str]:
    """`LabRecorderCLI <archivo> <consulta>…`, con el nombre BIDS ya compuesto (SPEC-tet-lab §6)."""
    return [str(exe), str(archivo), *consultas_streams]


def _abrir(cmd: list[str]) -> Any:  # pragma: no cover - se reemplaza en las pruebas
    return subprocess.Popen(
        cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
    )


class Grabacion:
    """Una grabación de LabRecorderCLI: se lanza, se mira y se para."""

    def __init__(self, exe: str, archivo: Path, consultas_streams: list[str],
                 abrir: Callable[[list[str]], Any] = _abrir, reloj: Callable[[], float | None] = local_clock):
        self.exe = exe
        self.archivo = Path(archivo)
        self.consultas = list(consultas_streams)
        self._abrir = abrir
        self._reloj = reloj
        self.proceso: Any = None
        self.inicio_lsl_s: float | None = None
        self.fin_lsl_s: float | None = None
        self.lineas: list[str] = []
        self.codigo: int | None = None
        self._hilo: threading.Thread | None = None

    # -- empezar y parar ------------------------------------------------------------------
    def empezar(self) -> None:
        if self.proceso is not None:
            raise ErrorLsl("Esta grabación ya empezó.")
        if not str(self.exe).strip():
            raise ErrorLsl("Falta la ruta de LabRecorderCLI en los ajustes.")
        if not Path(self.exe).is_file():
            raise ErrorLsl(f"No está LabRecorderCLI en {self.exe}. Corrígelo en Ajustes.")
        if self.archivo.exists():
            raise ErrorLsl(f"Ya existe {self.archivo.name}: tet-lab no sobrescribe.")
        # LabRecorder arma el árbol de la plantilla; aquí la carpeta ya está hecha, por si acaso.
        self.archivo.parent.mkdir(parents=True, exist_ok=True)
        try:
            self.proceso = self._abrir(comando(self.exe, self.archivo, self.consultas))
        except OSError as e:
            raise ErrorLsl(f"No se pudo lanzar LabRecorderCLI: {e}") from e
        self.inicio_lsl_s = self._reloj()
        self._hilo = threading.Thread(target=self._leer, daemon=True)
        self._hilo.start()

    def parar(self, espera: float = ESPERA_PARAR_S) -> None:
        """Le pide parar (un Enter por la entrada estándar) y, si no cierra, la termina."""
        if self.proceso is None:
            raise ErrorLsl("No hay ninguna grabación andando.")
        if self.fin_lsl_s is None:
            self.fin_lsl_s = self._reloj()
        try:
            if self.proceso.stdin is not None:
                self.proceso.stdin.write("\n")
                self.proceso.stdin.flush()
        except (OSError, ValueError):
            pass  # ya se cerró sola
        try:
            self.codigo = self.proceso.wait(timeout=espera)
        except Exception:
            self.proceso.terminate()
            try:
                self.codigo = self.proceso.wait(timeout=3)
            except Exception:  # pragma: no cover - solo si ni terminate funciona
                self.proceso.kill()
                self.codigo = self.proceso.poll()
        if self._hilo is not None:
            self._hilo.join(timeout=1)

    # -- estado ---------------------------------------------------------------------------
    @property
    def viva(self) -> bool:
        return self.proceso is not None and self.proceso.poll() is None

    @property
    def duracion_s(self) -> float | None:
        if self.inicio_lsl_s is None:
            return None
        fin = self.fin_lsl_s if self.fin_lsl_s is not None else self._reloj()
        return None if fin is None else round(fin - self.inicio_lsl_s, 3)

    def tamano(self) -> int:
        try:
            return self.archivo.stat().st_size
        except OSError:
            return 0

    def estado(self) -> dict[str, Any]:
        return {
            "viva": self.viva,
            "archivo": str(self.archivo),
            "inicio_lsl_s": self.inicio_lsl_s,
            "fin_lsl_s": self.fin_lsl_s,
            "duracion_s": self.duracion_s,
            "tamano": self.tamano(),
            "codigo": self.codigo,
            # Las últimas líneas que escribió la CLI, por si algo salió mal.
            "lineas": self.lineas[-40:],
        }

    def _leer(self) -> None:
        """Guarda lo que escribe la CLI mientras graba."""
        salida = getattr(self.proceso, "stdout", None)
        if salida is None:
            return
        try:
            for linea in salida:
                texto = linea.rstrip()
                if texto:
                    self.lineas.append(texto)
        except (OSError, ValueError):  # pragma: no cover - el proceso se cerró a mitad
            pass
