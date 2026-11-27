#!/usr/bin/env python3
"""El archivo de configuración que se lleva a la tablet (SPEC-tet-lab §8, SPEC-tet §6).

Se arma con lo que ya sabe la captura (participante, condición, dimensiones y los instantes LSL
que dejó LabRecorder) más los marcadores del eje, y queda en la carpeta de la captura con el
nombre `tet_{participante}_{ses}_{run}.json`. Si la tablet está conectada por USB con depuración,
se copia allá con ADB; si no, se descarga desde la página y se copia a mano.

El JSON va **sin BOM**: `json.load` y la app lo rechazan con él.
"""
from __future__ import annotations

import json
import os
import re
import unicodedata
import sys
from pathlib import Path
from typing import Any

# Los scripts que ya existen están en tet-app/scripts; se importan, no se copian (SPEC §3).
SCRIPTS = Path(__file__).resolve().parent.parent / "tet-app" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import quest_videos as qv  # noqa: E402
import tablet_videos as tv  # noqa: E402

from capturas import Captura, etiqueta_num  # noqa: E402

# Versión del archivo que entiende la app TET (SPEC-tet §6).
VERSION = 1
# Más marcadores que esto no caben con su etiqueta en el eje (SPEC-tet-lab §7).
MAX_MARCADORES = 12
# Máximo de dimensiones de una sesión (decisión del investigador, 2026-11-24).
MAX_DIMENSIONES = 6
# Resolución de `_ventanas.csv` según lo que dure la sesión (SPEC-tet-lab §8).
RESOLUCIONES = ((40 * 60, 10.0), (20 * 60, 5.0))
RESOLUCION_MIN = 0.1


class ErrorConfig(Exception):
    """El archivo no se puede escribir o copiar; el mensaje dice por qué."""


def nombre_archivo(participante: str, ses: str, run: str) -> str:
    """tet_P01_ses-001_run-001.json, con el código del participante apto para nombre de archivo."""
    limpio = re.sub(r"[^A-Za-z0-9]+", "_", participante.strip()).strip("_") or "participante"
    return f"tet_{limpio}_ses-{etiqueta_num(ses)}_run-{etiqueta_num(run)}.json"


def resolucion_sugerida(duracion_s: float) -> float:
    """1 s; 5 s si la sesión pasa de 20 minutos y 10 s si pasa de 40 (SPEC-tet-lab §8)."""
    for limite, paso in RESOLUCIONES:
        if duracion_s > limite:
            return paso
    return 1.0


def limpiar_marcadores(marcadores: Any, duracion_s: float) -> tuple[list[dict[str, Any]], list[str]]:
    """Marcadores en orden, con los tiempos redondeados; devuelve también los avisos.

    Los que caen fuera de [0, duracion_s] se descartan con un aviso (SPEC-tet-lab §7).
    """
    avisos: list[str] = []
    limpios: list[dict[str, Any]] = []
    fuera = 0
    for m in marcadores or []:
        if not isinstance(m, dict):
            continue
        try:
            t = float(m.get("t"))
        except (TypeError, ValueError):
            fuera += 1
            continue
        if not (0 <= t <= duracion_s):
            fuera += 1
            continue
        d: dict[str, Any] = {"t": round(t, 3), "etiqueta": str(m.get("etiqueta", "")).strip()}
        icono = str(m.get("icono", "")).strip()
        if icono:
            d["icono"] = icono
        limpios.append(d)
    limpios.sort(key=lambda d: d["t"])
    if fuera:
        avisos.append(f"{fuera} marcador(es) quedaron fuera de la sesión (0 a {duracion_s:g} s) y no se escribieron.")
    if len(limpios) > MAX_MARCADORES:
        avisos.append(f"Hay {len(limpios)} marcadores: con más de {MAX_MARCADORES} no caben las etiquetas en el eje.")
    return limpios, avisos


def preparar(
    captura: Captura,
    marcadores: Any = None,
    duracion_s: float | None = None,
    resolucion_s: float | None = None,
    inicio_local: str | None = None,
) -> dict[str, Any]:
    """Arma el archivo: `{"config": …, "avisos": [...], "errores": [...]}`.

    `duracion_s` sale de `fin_lsl_s − inicio_lsl_s`; si el investigador la corrige a mano, se
    avisa que la escala del tiempo LSL deja de ser 1 (SPEC-tet §10.2).
    """
    avisos: list[str] = []
    errores: list[str] = []

    de_la_grabacion = captura.duracion_s()
    dur = duracion_s if duracion_s is not None else de_la_grabacion
    try:
        dur = float(dur) if dur is not None else None
    except (TypeError, ValueError):
        dur = None
    if dur is None or dur <= 0:
        errores.append("Falta la duración de la sesión: páralá con LabRecorder o escríbela a mano.")
        dur = 0.0
    elif de_la_grabacion is not None and abs(dur - de_la_grabacion) > 0.0005:
        avisos.append(
            f"La duración ({dur:g} s) no es la de la grabación ({de_la_grabacion:g} s): la escala del "
            f"tiempo de LSL deja de ser 1 (queda {de_la_grabacion / dur:.6f})."
        )

    dims = [{k: str(v).strip() for k, v in d.items()} for d in (captura.dimensiones or [])]
    if not dims:
        errores.append("La captura no tiene dimensiones.")
    if len(dims) > MAX_DIMENSIONES:
        errores.append(f"No puede haber más de {MAX_DIMENSIONES} dimensiones.")
    if captura.participante.strip() == "":
        errores.append("La captura no tiene participante.")

    res = resolucion_s if resolucion_s is not None else resolucion_sugerida(dur)
    try:
        res = float(res)
    except (TypeError, ValueError):
        res = 1.0
    if res < RESOLUCION_MIN:
        errores.append(f"La resolución debe ser de al menos {RESOLUCION_MIN:g} s.")

    limpios, avisos_m = limpiar_marcadores(marcadores, dur)
    avisos += avisos_m
    if not limpios:
        avisos.append("No hay marcadores: el eje de TET quedará solo con la escala de minutos.")

    config = {
        "version": VERSION,
        "app": "tet",
        "participante": captura.participante.strip(),
        "condicion": captura.condicion,
        "sesion": {
            "id": f"sub-{etiqueta_num(captura.sub)}_ses-{etiqueta_num(captura.ses)}_run-{etiqueta_num(captura.run)}",
            "inicio_lsl_s": captura.inicio_lsl_s,
            "fin_lsl_s": captura.fin_lsl_s,
            "duracion_s": round(dur, 3),
            "inicio_local": inicio_local or captura.creada,
        },
        "marcadores": limpios,
        "dimensiones": dims,
        "orden_aleatorio": bool(captura.orden_aleatorio),
        "practica": bool(captura.practica),
        "resolucion_s": res,
    }
    if captura.inicio_lsl_s is None:
        avisos.append("La captura no trae los instantes de LSL: la columna tiempo_lsl_s quedará vacía.")
    return {"config": config, "avisos": avisos, "errores": errores}


def escribir(carpeta: Path, config: dict[str, Any]) -> Path:
    """Deja el archivo en la carpeta de la captura (sin BOM) y devuelve su ruta."""
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    sesion_id = str(config.get("sesion", {}).get("id", ""))
    ses = re.search(r"ses-([A-Za-z0-9]+)", sesion_id)
    run = re.search(r"run-([A-Za-z0-9]+)", sesion_id)
    ruta = carpeta / nombre_archivo(
        str(config.get("participante", "")),
        ses.group(1) if ses else "1",
        run.group(1) if run else "1",
    )
    tmp = ruta.with_name(ruta.name + ".tmp")
    tmp.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, ruta)
    return ruta


def nombre_base_trazas(participante: str, condicion: str) -> str:
    """`TET_{participante}_{condicion}_`, el principio de los archivos que exporta la app de TET.

    Es la misma limpieza del código que hace `sanitizeId` en `core/export.ts`: se quitan las
    tildes y lo que no sea letra o número pasa a «_» («Niño 3» → «Nino_3»).
    """
    sin_tildes = unicodedata.normalize("NFD", str(participante))
    sin_tildes = "".join(c for c in sin_tildes if unicodedata.category(c) != "Mn")
    limpio = re.sub(r"[^A-Za-z0-9]", "_", sin_tildes)
    return f"TET_{limpio}_{condicion}_"


def traer_de_tablet(captura: Any, carpeta: Path, origen: str = "/sdcard/Download",
                    run: Any = None, adb: str = "", serie: str = "") -> dict[str, Any]:
    """Copia de la tablet a `carpeta/traces` los archivos que exportó la app de TET.

    Son los 3 CSV y el JSON de esta captura: los que empiezan por
    `TET_{participante}_{condicion}_`. Si hay varias sesiones del mismo niño en la tablet se
    traen todas, y quien decide cuál vale es `integridad.py`. Devuelve qué se copió y de cuándo.
    """
    base = nombre_base_trazas(captura.participante, captura.condicion)
    try:
        ejecutor = run or qv.runner_real(adb or qv.buscar_adb(), serie or None)
        aparato = qv.Aparato(ejecutor, tv.TABLET)
        aparato.comprobar()
        remotos = aparato.listar((f"{origen}/{base}*.csv", f"{origen}/{base}*.json"))
        if not remotos:
            raise ErrorConfig(
                f"No hay archivos «{base}…» en {origen} de la tablet. ¿Ya terminó el niño y los"
                " descargó desde la pantalla final de TET?")
        destino = Path(carpeta) / "traces"
        copiados = []
        for r in remotos:
            aparato.traer(r, destino / r.nombre, log=lambda _m: None)
            copiados.append(r.nombre)
    except qv.ErrorAparato as e:
        raise ErrorConfig(str(e)) from e
    copiados.sort()
    return {"carpeta": str(destino), "archivos": copiados}


def enviar_a_tablet(ruta: Path, serie: str = "", destino: str = "/sdcard/Download",
                    run: Any = None, adb: str = "") -> str:
    """Copia el archivo a la tablet con ADB y devuelve dónde quedó (SPEC-tet-lab §8).

    `run` es el ejecutor de ADB; en las pruebas se pasa uno falso. ErrorConfig con lo que hay que
    hacer si la tablet no está conectada o no autorizó el PC.
    """
    ruta = Path(ruta)
    if not ruta.is_file():
        raise ErrorConfig(f"No existe el archivo {ruta}.")
    try:
        ejecutor = run or qv.runner_real(adb or qv.buscar_adb(), serie or None)
        aparato = qv.Aparato(ejecutor, tv.TABLET)
        aparato.comprobar()
        return aparato.enviar(ruta, destino)
    except qv.ErrorAparato as e:
        raise ErrorConfig(str(e)) from e
