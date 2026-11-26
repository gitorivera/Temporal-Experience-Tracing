#!/usr/bin/env python3
"""De los eventos del juego a los marcadores del eje de TET (SPEC-tet-lab §7).

El investigador no los escribe: salen del stream `JuegoEventos` del XDF (con el código de
`xdf_a_eventos.py`) o, si no está, del NDJSON que dejó el juego. Se proponen los mismos que ve
el niño hoy en TET-Kid (`childEvents` de `core/events.ts`): los combos de 3 aciertos, los premios
y los inicios de partida y de nivel. Ni errores, ni fin de partida, ni los demás aciertos.

El tiempo va en **segundos de la sesión**: `t = t_lsl − inicio_lsl_s`. Los que caen fuera de
`[0, duracion_s]` se descartan con un aviso, y con más de 12 no caben las etiquetas en el eje.

Las etiquetas se traducen a algo que pueda leer un niño («inicio nivel 2» → «Nivel 2»); en la
página se pueden cambiar una por una.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any

SCRIPTS = Path(__file__).resolve().parent.parent / "tet-app" / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import xdf_a_eventos as xe  # noqa: E402

# El acierto con este objetivo completa el tablero: es el combo de 3 (GAME-SPECS §5).
OBJETIVO_COMBO = 3
# Con más de estos, las etiquetas se montan en el eje (SPEC-tet-lab §7).
MAX_MARCADORES = 12
# Dos marcadores más cerca que esto son el mismo momento para el niño (el combo y su premio).
MINIMO_ENTRE_S = 1.0
# Claves donde puede venir el tiempo y la etiqueta en el NDJSON del juego.
CLAVES_TIEMPO = ("lsl", "lsl_time", "lsl_s", "t_lsl", "tiempo_lsl", "timestamp_lsl", "time", "t")
CLAVES_ETIQUETA = ("evento", "event", "etiqueta", "label", "marker", "name", "tipo", "type")

Evento = tuple[float, str]


def normalizar(texto: str) -> str:
    """Sin tildes, en minúsculas y sin espacios alrededor, como el `normalize` de la app."""
    base = unicodedata.normalize("NFD", texto)
    return "".join(c for c in base if unicodedata.category(c) != "Mn").lower().strip()


def objetivo_de(etiqueta: str) -> int | None:
    m = re.search(r"\bobjetivo\s*(\d+)", normalizar(etiqueta))
    return int(m.group(1)) if m else None


def es_acierto(etiqueta: str) -> bool:
    return bool(re.match(r"^aciertos?\b", normalizar(etiqueta)))


def del_nino(eventos: list[Evento]) -> list[Evento]:
    """Los que ve el niño: combos de 3 aciertos, premios e inicios (igual que `childEvents`)."""
    con_objetivo = any(es_acierto(e) and objetivo_de(e) is not None for _, e in eventos)
    salida = []
    for t, etiqueta in eventos:
        if es_acierto(etiqueta):
            if not con_objetivo or objetivo_de(etiqueta) == OBJETIVO_COMBO:
                salida.append((t, etiqueta))
        elif re.match(r"^(premios?|inicio)\b", normalizar(etiqueta)):
            salida.append((t, etiqueta))
    return salida


def icono_para(etiqueta: str) -> str:
    """El mismo ícono que le pondría la app por la etiqueta (`iconFor` de core/events.ts)."""
    l = normalizar(etiqueta)
    if re.search(r"\b(acierto|aciertos|correct[oa]?|bien|hit)\b", l):
        return "⭐"
    if re.search(r"\b(error|errores|fallo|falla|incorrect[oa]|miss|fail)\b", l):
        return "❌"
    if re.search(r"\b(fin|final\w*|termin\w*|end)\b", l):
        return "🏁"
    if re.search(r"\b(inicio|empieza|comienzo|nivel|start|level)\b", l):
        return "🚩"
    if re.search(r"\b(premio|recompensa|reward|bonus)\b", l):
        return "🎁"
    return "◆"


def etiqueta_amable(etiqueta: str) -> str:
    """Lo que leerá el niño: «inicio nivel 2» → «Nivel 2» (SPEC-tet-lab §7)."""
    l = normalizar(etiqueta)
    if re.match(r"^inicio[_ ]partida", l):
        return "Empezaste a jugar"
    m = re.match(r"^inicio[_ ]nivel[_ ]?(\d+)?", l)
    if m:
        return f"Nivel {m.group(1)}" if m.group(1) else "Nivel nuevo"
    if es_acierto(l):
        return "Tres seguidas" if objetivo_de(l) == OBJETIVO_COMBO else "Acierto"
    if re.match(r"^premios?\b", l):
        return "Premio"
    if re.match(r"^fin[_ ]partida", l):
        return "Fin del juego"
    return etiqueta.strip().capitalize()


# ---------------------------------------------------------------------------------------------
# De dónde salen los eventos


def eventos_xdf(ruta: Path, stream: str | None = None) -> list[Evento]:
    """(t_lsl, etiqueta) del stream del juego, con el código de `xdf_a_eventos.py`."""
    try:
        import pyxdf
    except ImportError as e:  # pragma: no cover - depende de la instalación
        raise RuntimeError("Falta pyxdf: instálalo con «pip install pyxdf».") from e
    streams, _ = pyxdf.load_xdf(str(ruta))
    elegido = xe.pick_stream(streams, stream)
    return xe.rows_from_stream(elegido)


def _numero(x: Any) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if v == v and abs(v) != float("inf") else None


def eventos_ndjson(ruta: Path) -> list[Evento]:
    """(t_lsl, etiqueta) del NDJSON del juego: una línea JSON por evento.

    El NDJSON lo escribe el juego y aquí se lee con mano ancha: vale cualquiera de las claves
    habituales para el tiempo de LSL y para la etiqueta. Lo que no traiga las dos se ignora.
    """
    salida: list[Evento] = []
    for linea in Path(ruta).read_text(encoding="utf-8", errors="replace").splitlines():
        linea = linea.strip()
        if not linea:
            continue
        try:
            d = json.loads(linea)
        except json.JSONDecodeError:
            continue
        if not isinstance(d, dict):
            continue
        t = next((_numero(d[k]) for k in CLAVES_TIEMPO if k in d and _numero(d[k]) is not None), None)
        etiqueta = next((str(d[k]).strip() for k in CLAVES_ETIQUETA if d.get(k)), "")
        if t is None or etiqueta == "":
            continue
        salida.append((t, etiqueta))
    salida.sort(key=lambda e: e[0])
    return salida


def buscar_fuente(carpeta: Path) -> tuple[str, Path] | None:
    """El XDF de la captura o, si no está, su NDJSON. None si no hay ninguno."""
    carpeta = Path(carpeta)
    xdfs = sorted(carpeta.glob("*.xdf"))
    if xdfs:
        return "xdf", xdfs[0]
    ndjson = sorted(carpeta.glob("*.ndjson"))
    if ndjson:
        return "ndjson", ndjson[0]
    return None


# ---------------------------------------------------------------------------------------------
# Los marcadores del eje


def tramo(eventos: list[Evento]) -> tuple[float, float] | None:
    """Primer y último evento del juego, en tiempo de LSL; None si no hay ninguno."""
    if not eventos:
        return None
    tiempos = [t for t, _ in eventos]
    return min(tiempos), max(tiempos)


def agrupar(marcadores: list[dict[str, Any]], minimo_s: float = MINIMO_ENTRE_S) -> list[dict[str, Any]]:
    """Junta los que caen casi en el mismo instante y deja el primero.

    En una partida de verdad, cada combo de 3 aciertos trae su premio en el mismo segundo: sin
    esto, el eje tendría el doble de marcadores encimados.
    """
    salida: list[dict[str, Any]] = []
    for m in marcadores:
        if salida and m["t"] - salida[-1]["t"] < minimo_s:
            salida[-1]["juntos"] = salida[-1].get("juntos", 1) + 1
            continue
        salida.append(dict(m))
    return salida


def repartidos(marcadores: list[dict[str, Any]], n: int) -> list[dict[str, Any]]:
    """Deja `n` marcadores lo más repartidos posible a lo largo del eje (el primero y el último).

    Una partida de 20 minutos deja cientos de eventos; el eje solo aguanta una docena de
    etiquetas, y quitarlos a mano uno por uno no es manera.
    """
    if n <= 0 or len(marcadores) <= n:
        return [dict(m) for m in marcadores]
    if n == 1:
        return [dict(marcadores[0])]
    t0, t1 = marcadores[0]["t"], marcadores[-1]["t"]
    usados: set[int] = set()
    for k in range(n):
        objetivo = t0 + (t1 - t0) * k / (n - 1)
        libres = [i for i in range(len(marcadores)) if i not in usados]
        usados.add(min(libres, key=lambda i: abs(marcadores[i]["t"] - objetivo)))
    return [dict(marcadores[i]) for i in sorted(usados)]


def proponer(eventos: list[Evento], inicio_lsl_s: float, duracion_s: float,
             maximo: int = 0) -> dict[str, Any]:
    """Marcadores del eje a partir de los eventos del juego, en segundos de la sesión.

    Con `maximo` se queda con esos, repartidos por el eje; con 0, con todos (y avisa si son
    demasiados para que quepan las etiquetas).
    """
    avisos: list[str] = []
    salida: list[dict[str, Any]] = []
    fuera = 0
    for t_lsl, etiqueta in del_nino(eventos):
        t = t_lsl - inicio_lsl_s
        if not (0 <= t <= duracion_s):
            fuera += 1
            continue
        salida.append({"t": round(t, 3), "etiqueta": etiqueta_amable(etiqueta),
                       "icono": icono_para(etiqueta), "original": etiqueta})
    salida.sort(key=lambda m: m["t"])
    if fuera:
        avisos.append(f"{fuera} evento(s) caen fuera de la sesión (0 a {duracion_s:g} s) y no se proponen.")

    antes = len(salida)
    salida = agrupar(salida)
    juntos = antes - len(salida)
    if juntos:
        avisos.append(f"{juntos} evento(s) caían a menos de {MINIMO_ENTRE_S:g} s de otro (el combo y su "
                      "premio, por ejemplo) y se dejó solo el primero.")
    if maximo > 0 and len(salida) > maximo:
        quitados = len(salida) - maximo
        salida = repartidos(salida, maximo)
        avisos.append(f"De {quitados + maximo} marcadores se dejaron {maximo}, repartidos por el eje; "
                      "los demás se pueden volver a traer subiendo el máximo.")
    elif len(salida) > MAX_MARCADORES:
        avisos.append(f"Son {len(salida)} marcadores: con más de {MAX_MARCADORES} no caben las etiquetas "
                      "en el eje; quita los que sobren o pon un máximo.")
    if not salida:
        avisos.append("El juego no dejó ninguno de los eventos que ve el niño: el eje quedará solo "
                      "con la escala de minutos.")
    return {"marcadores": salida, "avisos": avisos}


def de_la_captura(carpeta: Path, inicio_lsl_s: float | None, duracion_s: float | None,
                  maximo: int = 0) -> dict[str, Any]:
    """Lee la captura y propone los marcadores. Dice de dónde salieron y qué tramo ocupa el juego."""
    fuente = buscar_fuente(carpeta)
    if fuente is None:
        return {"marcadores": [], "origen": "", "avisos": ["No hay XDF ni NDJSON en la carpeta de la captura."],
                "tramo": None, "eventos": 0}
    origen, ruta = fuente
    try:
        eventos = eventos_xdf(ruta) if origen == "xdf" else eventos_ndjson(ruta)
    except SystemExit as e:  # pick_stream se queja así cuando hay varios streams de marcadores
        return {"marcadores": [], "origen": ruta.name, "avisos": [str(e)], "tramo": None, "eventos": 0}
    except Exception as e:
        return {"marcadores": [], "origen": ruta.name, "avisos": [f"No se pudo leer {ruta.name}: {e}"],
                "tramo": None, "eventos": 0}

    t_juego = tramo(eventos)
    salida: dict[str, Any] = {"origen": ruta.name, "eventos": len(eventos), "tramo": None}
    if t_juego is not None and inicio_lsl_s is not None:
        salida["tramo"] = {"desde": round(t_juego[0] - inicio_lsl_s, 3), "hasta": round(t_juego[1] - inicio_lsl_s, 3)}
    if inicio_lsl_s is None or duracion_s is None or duracion_s <= 0:
        return {**salida, "marcadores": [],
                "avisos": ["Faltan los tiempos de LSL o la duración: para o escribe los tiempos y vuelve a intentar."]}
    return {**salida, **proponer(eventos, inicio_lsl_s, duracion_s, maximo)}
