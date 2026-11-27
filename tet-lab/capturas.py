#!/usr/bin/env python3
"""El estado de una captura: el nombre BIDS, su carpeta y la bitácora (SPEC-tet-lab §4 y §5.3).

El nombre se compone con las mismas reglas que lee `xdf_a_bids.py`, que es quien después
convierte la captura; por eso las etiquetas salen de su `etiqueta_bids`:

    sourcedata/sub-001/ses-001/eeg/run-001_acq-quest/
        sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg.xdf

tet-lab **nunca sobrescribe**: si ya hay un XDF con ese nombre, dice cuál es el `run-` libre.
La bitácora de cada captura queda en `captura.json`, dentro de su carpeta, para poder retomarla
si se cierra el navegador.
"""
from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

# Los scripts que ya existen están en tet-app/scripts; se importan, no se copian (SPEC §3).
SCRIPTS = Path(__file__).resolve().parent.parent / "tet-app" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import xdf_a_bids as xb  # noqa: E402

MODALIDADES = ("eeg", "beh")
ACQS = ("quest", "tablet")
# La condición que llevan los archivos de TET sale del `acq-` de la captura, no del
# participante: así la segunda sesión no queda etiquetada con la condición de la primera.
CONDICION_POR_ACQ = {"quest": "RM", "tablet": "Tablet"}
ARCHIVO_CAPTURA = "captura.json"
MAX_DIMENSIONES = 6


class ErrorCaptura(Exception):
    """Algo impide preparar la captura; el mensaje dice qué."""


# El formulario manda a veces la entidad entera («sub-001»): el prefijo se quita antes de contar.
PREFIJO_RE = re.compile(r"^(?:sub|ses|run|acq|task)-", re.I)


def etiqueta_num(valor: Any, ancho: int = 3) -> str:
    """«1», 1, «001» o «sub-001» → «001»; lo que no sea un número queda como etiqueta BIDS («P1»)."""
    texto = PREFIJO_RE.sub("", str(valor).strip())
    m = re.fullmatch(r"0*(\d+)", texto)
    if m:
        return m.group(1).zfill(ancho)
    limpio = xb.etiqueta_bids(texto)
    if limpio == "":
        raise ErrorCaptura(f"«{valor}» no sirve como etiqueta BIDS.")
    return limpio


def nombre_base(sub: str, ses: str, task: str, acq: str, run: str, modalidad: str) -> str:
    """sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg (sin extensión)."""
    if modalidad not in MODALIDADES:
        raise ErrorCaptura(f"La modalidad debe ser {' o '.join(MODALIDADES)}.")
    tarea = xb.etiqueta_bids(task) or "colorquest"
    partes = [f"sub-{etiqueta_num(sub)}", f"ses-{etiqueta_num(ses)}", f"task-{tarea}"]
    if acq:
        partes.append(f"acq-{xb.etiqueta_bids(acq)}")
    partes.append(f"run-{etiqueta_num(run)}")
    partes.append(modalidad)
    return "_".join(partes)


def carpeta_relativa(sub: str, ses: str, acq: str, run: str, modalidad: str) -> Path:
    """sub-001/ses-001/eeg/run-001_acq-quest, tal como la arma la plantilla de LabRecorder."""
    hoja = f"run-{etiqueta_num(run)}" + (f"_acq-{xb.etiqueta_bids(acq)}" if acq else "")
    return Path(f"sub-{etiqueta_num(sub)}") / f"ses-{etiqueta_num(ses)}" / modalidad / hoja


def runs_usados(sourcedata: Path, sub: str) -> set[int]:
    """Los `run-` que ya tiene ese participante, en cualquier sesión y modalidad."""
    usados: set[int] = set()
    raiz = Path(sourcedata) / f"sub-{etiqueta_num(sub)}"
    if not raiz.exists():
        return usados
    for ruta in raiz.rglob("*"):
        m = re.search(r"run-(\d+)", ruta.name)
        if m and (ruta.is_dir() or ruta.suffix.lower() == ".xdf"):
            usados.add(int(m.group(1)))
    return usados


def siguiente_run(sourcedata: Path | None, sub: str) -> int:
    """El `run-` libre más bajo; 1 si el participante todavía no tiene ninguno (SPEC §5.3)."""
    if sourcedata is None:
        return 1
    usados = runs_usados(sourcedata, sub)
    n = 1
    while n in usados:
        n += 1
    return n


@dataclass
class Captura:
    """Una pasada: el nombre, dónde va y lo que se ha hecho con ella."""

    sub: str
    ses: str
    run: str
    acq: str
    modalidad: str
    task: str = "colorquest"
    # Código del participante tal como lo escribe el investigador (va en los archivos de TET).
    participante: str = ""
    dimensiones: list[dict[str, str]] = field(default_factory=list)
    practica: bool = True
    orden_aleatorio: bool = True
    creada: str = ""
    # Los pone LabRecorder al parar (fase 6); de aquí salen los tiempos del archivo de TET.
    inicio_lsl_s: float | None = None
    fin_lsl_s: float | None = None
    bitacora: list[dict[str, str]] = field(default_factory=list)

    @property
    def condicion(self) -> str:
        """«RM» o «Tablet», sacada del `acq-`; es la etiqueta que llevan los archivos de TET."""
        return CONDICION_POR_ACQ.get(self.acq, "RM")

    @property
    def nombre(self) -> str:
        return nombre_base(self.sub, self.ses, self.task, self.acq, self.run, self.modalidad)

    @property
    def relativa(self) -> Path:
        return carpeta_relativa(self.sub, self.ses, self.acq, self.run, self.modalidad)

    def carpeta(self, sourcedata: Path) -> Path:
        return Path(sourcedata) / self.relativa

    def ruta_xdf(self, sourcedata: Path) -> Path:
        return self.carpeta(sourcedata) / f"{self.nombre}.xdf"

    def duracion_s(self) -> float | None:
        """Lo que duró la grabación, si ya se paró."""
        if self.inicio_lsl_s is None or self.fin_lsl_s is None:
            return None
        return round(self.fin_lsl_s - self.inicio_lsl_s, 3)

    def anotar(self, paso: str, mensaje: str) -> None:
        self.bitacora.append({
            "instante": datetime.now().astimezone().isoformat(timespec="seconds"),
            "paso": paso,
            "mensaje": mensaje,
        })

    # -- disco ------------------------------------------------------------------------------
    def a_dict(self) -> dict[str, Any]:
        return {
            "sub": self.sub, "ses": self.ses, "run": self.run, "acq": self.acq,
            "modalidad": self.modalidad, "task": self.task,
            "participante": self.participante, "condicion": self.condicion,
            "dimensiones": self.dimensiones, "practica": self.practica,
            "orden_aleatorio": self.orden_aleatorio, "creada": self.creada,
            "inicio_lsl_s": self.inicio_lsl_s, "fin_lsl_s": self.fin_lsl_s,
            "nombre": self.nombre, "bitacora": self.bitacora,
        }

    def guardar(self, sourcedata: Path) -> Path:
        ruta = self.carpeta(sourcedata) / ARCHIVO_CAPTURA
        ruta.parent.mkdir(parents=True, exist_ok=True)
        tmp = ruta.with_name(ruta.name + ".tmp")
        tmp.write_text(json.dumps(self.a_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        os.replace(tmp, ruta)
        return ruta


def de_dict(d: dict[str, Any]) -> Captura:
    """Captura guardada en `captura.json`; los campos que no estén toman su valor por defecto."""
    return Captura(
        sub=str(d.get("sub", "")), ses=str(d.get("ses", "")), run=str(d.get("run", "")),
        acq=str(d.get("acq", "")), modalidad=str(d.get("modalidad", "beh")),
        task=str(d.get("task", "colorquest")),
        participante=str(d.get("participante", "")),
        dimensiones=list(d.get("dimensiones") or []),
        practica=bool(d.get("practica", True)),
        orden_aleatorio=bool(d.get("orden_aleatorio", True)),
        creada=str(d.get("creada", "")),
        inicio_lsl_s=d.get("inicio_lsl_s"), fin_lsl_s=d.get("fin_lsl_s"),
        bitacora=list(d.get("bitacora") or []),
    )


def leer(carpeta: Path) -> Captura | None:
    """La captura guardada en esa carpeta; None si no hay ninguna o el archivo está dañado."""
    ruta = Path(carpeta) / ARCHIVO_CAPTURA
    try:
        return de_dict(json.loads(ruta.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError, TypeError):
        return None


def listar(sourcedata: Path | None, limite: int = 50) -> list[dict[str, Any]]:
    """Las capturas que hay en `sourcedata`, de la más nueva a la más vieja."""
    if sourcedata is None or not Path(sourcedata).exists():
        return []
    salida: list[dict[str, Any]] = []
    for ruta in Path(sourcedata).rglob(ARCHIVO_CAPTURA):
        c = leer(ruta.parent)
        if c is None:
            continue
        d = c.a_dict()
        d["carpeta"] = str(ruta.parent)
        d["tiene_xdf"] = c.ruta_xdf(sourcedata).exists()
        salida.append(d)
    salida.sort(key=lambda d: str(d.get("creada", "")), reverse=True)
    return salida[:limite]


# ---------------------------------------------------------------------------------------------
# Preparar una captura nueva


def validar(datos: dict[str, Any]) -> list[str]:
    """Lo que impide preparar la captura, con el nombre del campo (SPEC-tet-lab §5.3)."""
    errores: list[str] = []
    if str(datos.get("participante", "")).strip() == "":
        errores.append("Falta el participante.")
    for campo in ("sub", "ses", "run"):
        if str(datos.get(campo, "")).strip() == "":
            errores.append(f"Falta «{campo}».")
    if datos.get("modalidad") not in MODALIDADES:
        errores.append("La modalidad debe ser «eeg» (con gorro) o «beh» (sin gorro).")
    if datos.get("acq") not in ACQS:
        errores.append("La condición debe ser «quest» o «tablet».")
    dims = datos.get("dimensiones") or []
    if not isinstance(dims, list) or len(dims) == 0:
        errores.append("Hace falta al menos una dimensión.")
    elif len(dims) > MAX_DIMENSIONES:
        errores.append(f"No puede haber más de {MAX_DIMENSIONES} dimensiones en una sesión.")
    else:
        nombres = [str(d.get("nombre", "")).strip().lower() for d in dims]
        if any(n == "" for n in nombres):
            errores.append("Hay una dimensión sin nombre.")
        if len(set(nombres)) != len(nombres):
            errores.append("Hay dos dimensiones con el mismo nombre.")
    return errores


def vista_previa(sourcedata: Path | None, datos: dict[str, Any]) -> dict[str, Any]:
    """Cómo quedaría la captura: nombre, carpeta, si ya existe y qué `run-` está libre."""
    try:
        nombre = nombre_base(datos.get("sub", ""), datos.get("ses", ""), datos.get("task", "colorquest"),
                             datos.get("acq", ""), datos.get("run", ""), datos.get("modalidad", "beh"))
        relativa = carpeta_relativa(datos.get("sub", ""), datos.get("ses", ""), datos.get("acq", ""),
                                    datos.get("run", ""), datos.get("modalidad", "beh"))
    except ErrorCaptura as e:
        return {"errores": [str(e)], "nombre": "", "carpeta": "", "existe": False, "run_libre": 1}

    carpeta = Path(sourcedata) / relativa if sourcedata is not None else relativa
    existe = (carpeta / f"{nombre}.xdf").exists()
    errores = validar(datos)
    if sourcedata is None:
        errores.append("Falta el Study Root en los ajustes: no se sabe dónde guardar la captura.")
    libre = siguiente_run(sourcedata, datos.get("sub", "")) if sourcedata is not None else 1
    if existe:
        errores.append(f"Ya hay una captura con ese nombre. El siguiente run- libre es {libre}.")
    return {
        "nombre": nombre,
        "archivo": f"{nombre}.xdf",
        "carpeta": str(carpeta),
        "relativa": str(relativa).replace("\\", "/"),
        "existe": existe,
        "run_libre": libre,
        "errores": errores,
    }


def crear(sourcedata: Path, datos: dict[str, Any]) -> Captura:
    """Crea la carpeta de la captura y su `captura.json`. ErrorCaptura si algo no cuadra."""
    previa = vista_previa(sourcedata, datos)
    if previa["errores"]:
        raise ErrorCaptura(" ".join(previa["errores"]))
    c = Captura(
        sub=etiqueta_num(datos["sub"]), ses=etiqueta_num(datos["ses"]), run=etiqueta_num(datos["run"]),
        acq=str(datos["acq"]), modalidad=str(datos["modalidad"]),
        task=str(datos.get("task", "colorquest")),
        participante=str(datos["participante"]).strip(),
        dimensiones=[{k: str(v) for k, v in d.items()} for d in datos["dimensiones"]],
        practica=bool(datos.get("practica", True)),
        orden_aleatorio=bool(datos.get("orden_aleatorio", True)),
        creada=datetime.now().astimezone().isoformat(timespec="seconds"),
    )
    c.carpeta(sourcedata).mkdir(parents=True, exist_ok=True)
    c.anotar("preparada", f"Carpeta lista para {c.nombre}.xdf")
    c.guardar(sourcedata)
    return c
