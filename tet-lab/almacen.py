#!/usr/bin/env python3
"""Los datos que recuerda tet-lab: participantes, plantillas de dimensiones y ajustes.

Todo son archivos JSON en `datos/`, que se leen y se escriben enteros; no hay base de datos
porque son unas pocas decenas de filas y así se pueden mirar y respaldar a mano.

Al guardar un participante se actualiza también `participants.tsv` del conjunto BIDS, con las
columnas que ese archivo ya tiene (SPEC-tet-lab §5.1): las demás no se tocan.
"""
from __future__ import annotations

import csv
import json
import os
import re
import unicodedata
from pathlib import Path
from typing import Any

CARPETA = Path(__file__).resolve().parent / "datos"

# Nombre del archivo de participantes del conjunto BIDS y el valor que BIDS usa para «no se sabe».
PARTICIPANTS_TSV = "participants.tsv"
NA = "n/a"

ORDENES = ("quest_tablet", "tablet_quest")
AWARENESS = ("aware", "unaware")
# Ajustes que son rutas: el Explorador de Windows («Copiar como ruta de acceso») las pega entre
# comillas y así no las encuentra nadie, de modo que se las quitamos al leerlas y al guardarlas.
RUTAS_AJUSTES = ("study_root", "labrecorder_cli")


def limpiar_ruta(valor: Any) -> str:
    """Quita los espacios y las comillas que envuelven a una ruta pegada desde el Explorador."""
    texto = str(valor).strip()
    for comilla in ('"', "'"):
        if len(texto) >= 2 and texto.startswith(comilla) and texto.endswith(comilla):
            texto = texto[1:-1].strip()
    return texto


AJUSTES_POR_DEFECTO: dict[str, Any] = {
    # Carpeta «sourcedata» del conjunto BIDS: la misma que LabRecorder usa como Study Root.
    "study_root": "",
    # LabRecorderCLI.exe; se usa en la fase 6. Es la ruta del PC de la captura y se puede
    # cambiar en Ajustes: lo que esté guardado en `ajustes.json` manda sobre esto.
    "labrecorder_cli": r"C:\Users\gitor\Documents\Unity\LabRecorder-1.17.0-Win_amd64\LabRecorderCLI.exe",
    # Serie ADB de la tablet; vacío = la única que esté conectada.
    "tablet_serie": "",
    # Carpeta de la tablet donde queda el archivo de configuración.
    "tablet_destino": "/sdcard/Download",
    # Entidad `task-` del nombre BIDS.
    "task": "colorquest",
}

DIMENSIONES_POR_DEFECTO: list[dict[str, str]] = [
    {"nombre": "Diversión", "pregunta": "¿Cuánto te estabas divirtiendo?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
    {"nombre": "Esfuerzo", "pregunta": "¿Cuánto esfuerzo estabas haciendo?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
    {"nombre": "Aburrimiento", "pregunta": "¿Qué tan aburrido estabas?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
    {"nombre": "Pensar en otra cosa", "pregunta": "¿Cuánto pensabas en cosas que no eran el juego?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
]

CAMPOS_DIMENSION = ("nombre", "pregunta", "etiquetaInferior", "etiquetaSuperior")


class ErrorDatos(Exception):
    """Lo que se quiso guardar no sirve; el mensaje dice qué falta."""


# ---------------------------------------------------------------------------------------------
# Archivos JSON


def leer_json(ruta: Path, por_defecto: Any) -> Any:
    """Contenido de `ruta`; `por_defecto` si no existe o está dañado (no se pierde el archivo)."""
    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return por_defecto


def escribir_json(ruta: Path, datos: Any) -> None:
    """Escribe el archivo entero de una vez: primero a un `.tmp` y después se reemplaza."""
    ruta.parent.mkdir(parents=True, exist_ok=True)
    tmp = ruta.with_name(ruta.name + ".tmp")
    tmp.write_text(json.dumps(datos, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, ruta)


# ---------------------------------------------------------------------------------------------
# Participantes


def sin_tildes(texto: str) -> str:
    base = unicodedata.normalize("NFD", texto)
    return "".join(c for c in base if unicodedata.category(c) != "Mn")


def codigo_limpio(texto: str) -> str:
    """Código del participante sin espacios ni símbolos raros: «Niño 3» → «Nino_3»."""
    return re.sub(r"[^A-Za-z0-9]+", "_", sin_tildes(texto).strip()).strip("_")


def numero_bids(etiqueta: str) -> int:
    """«sub-012» → 12; 0 si no trae número."""
    m = re.search(r"(\d+)", etiqueta or "")
    return int(m.group(1)) if m else 0


def siguiente_bids(participantes: list[dict[str, Any]]) -> str:
    """El `sub-` libre más bajo: el mayor que haya, más uno (los archivados también cuentan)."""
    mayor = max((numero_bids(p.get("bids", "")) for p in participantes), default=0)
    return f"sub-{mayor + 1:03d}"


def normalizar_participante(p: dict[str, Any], otros: list[dict[str, Any]]) -> dict[str, Any]:
    """Comprueba y completa un participante. ErrorDatos si el código falta o está repetido."""
    codigo = str(p.get("codigo", "")).strip()
    if codigo == "":
        raise ErrorDatos("Falta el código del participante.")
    bids = str(p.get("bids", "")).strip()
    for otro in otros:
        if otro.get("codigo", "").strip().lower() == codigo.lower() and otro.get("bids") != bids:
            raise ErrorDatos(f"Ya hay un participante con el código «{codigo}» ({otro.get('bids')}).")
    if bids == "":
        bids = siguiente_bids(otros)
    if not re.fullmatch(r"sub-[A-Za-z0-9]+", bids):
        raise ErrorDatos(f"«{bids}» no es un identificador BIDS válido (debe ser algo como sub-001).")

    # El participante no guarda condición: la de cada captura sale de su `acq-`
    # (`CONDICION_POR_ACQ` en capturas.py) y el `orden` dice cuál le toca en cada sesión.
    orden = str(p.get("orden", "")) or NA
    if orden not in (*ORDENES, NA):
        raise ErrorDatos(f"El orden debe ser {' o '.join(ORDENES)}.")
    awareness = str(p.get("awareness", "")) or NA
    if awareness not in (*AWARENESS, NA):
        raise ErrorDatos(f"«awareness» debe ser {' o '.join(AWARENESS)}.")

    return {
        "codigo": codigo,
        "bids": bids,
        "orden": orden,
        "awareness": awareness,
        "edad": str(p.get("edad", "")).strip(),
        "nacimiento": str(p.get("nacimiento", "")).strip(),
        "notas": str(p.get("notas", "")).strip(),
        "archivado": bool(p.get("archivado", False)),
    }


def fusionar(participantes: list[dict[str, Any]], nuevo: dict[str, Any]) -> list[dict[str, Any]]:
    """Reemplaza al participante con el mismo `bids`, o lo agrega al final. Nunca borra."""
    salida = [p for p in participantes]
    for i, p in enumerate(salida):
        if p.get("bids") == nuevo["bids"]:
            salida[i] = nuevo
            return salida
    salida.append(nuevo)
    return salida


# ---------------------------------------------------------------------------------------------
# participants.tsv del conjunto BIDS


def leer_tsv(ruta: Path) -> tuple[list[str], list[dict[str, str]]]:
    if not ruta.exists():
        return [], []
    with ruta.open(encoding="utf-8", newline="") as f:
        lector = csv.DictReader(f, delimiter="\t")
        return list(lector.fieldnames or []), [dict(fila) for fila in lector]


def escribir_tsv(ruta: Path, columnas: list[str], filas: list[dict[str, str]]) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    tmp = ruta.with_name(ruta.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as f:
        escritor = csv.DictWriter(f, fieldnames=columnas, delimiter="\t", lineterminator="\n",
                                  restval=NA, extrasaction="ignore")
        escritor.writeheader()
        escritor.writerows(filas)
    os.replace(tmp, ruta)


def actualizar_participants_tsv(raiz_bids: Path, participantes: list[dict[str, Any]]) -> Path | None:
    """Pone `order` y `awareness` de cada participante en participants.tsv (SPEC-tet-lab §5.1).

    No toca las demás columnas de las filas que ya estaban, y a las nuevas les pone «n/a». Si el
    archivo no existe (todavía no hay conjunto BIDS), no se escribe nada y devuelve None.
    """
    ruta = raiz_bids / PARTICIPANTS_TSV
    columnas, filas = leer_tsv(ruta)
    if not columnas:
        return None
    por_id = {fila.get("participant_id", ""): fila for fila in filas}
    for p in participantes:
        fila = por_id.get(p["bids"])
        if fila is None:
            fila = {c: NA for c in columnas}
            fila["participant_id"] = p["bids"]
            filas.append(fila)
            por_id[p["bids"]] = fila
        if "order" in columnas:
            fila["order"] = p.get("orden") or NA
        if "awareness" in columnas:
            fila["awareness"] = p.get("awareness") or NA
        # La edad solo se escribe si el investigador la anotó y la columna está vacía.
        if "age" in columnas and p.get("edad") and fila.get("age", NA) in ("", NA):
            fila["age"] = p["edad"]
    filas.sort(key=lambda f: numero_bids(f.get("participant_id", "")))
    escribir_tsv(ruta, columnas, filas)
    return ruta


# ---------------------------------------------------------------------------------------------
# Dimensiones


def normalizar_dimensiones(lista: Any) -> list[dict[str, str]]:
    """Deja las dimensiones con sus 4 campos, sin espacios sobrantes y sin nombres repetidos."""
    if not isinstance(lista, list):
        raise ErrorDatos("Las dimensiones deben venir en una lista.")
    salida: list[dict[str, str]] = []
    vistos: set[str] = set()
    for i, d in enumerate(lista, 1):
        if not isinstance(d, dict):
            raise ErrorDatos(f"La dimensión {i} no es un objeto.")
        limpia = {c: str(d.get(c, "")).strip() for c in CAMPOS_DIMENSION}
        if all(v == "" for v in limpia.values()):
            continue  # fila vacía: se ignora
        faltan = [c for c, v in limpia.items() if v == ""]
        if faltan:
            raise ErrorDatos(f"La dimensión {i} («{limpia['nombre'] or '?'}») no tiene {', '.join(faltan)}.")
        clave = limpia["nombre"].lower()
        if clave in vistos:
            raise ErrorDatos(f"Hay dos dimensiones con el nombre «{limpia['nombre']}».")
        vistos.add(clave)
        salida.append(limpia)
    return salida


# ---------------------------------------------------------------------------------------------
# El almacén


class Almacen:
    """Los tres archivos de `datos/`. Se lee del disco en cada llamada: son archivos pequeños."""

    def __init__(self, carpeta: Path = CARPETA):
        self.carpeta = Path(carpeta)

    # -- ajustes --------------------------------------------------------------------------
    @property
    def ruta_ajustes(self) -> Path:
        return self.carpeta / "ajustes.json"

    def ajustes(self) -> dict[str, Any]:
        guardados = leer_json(self.ruta_ajustes, {})
        datos = dict(AJUSTES_POR_DEFECTO)
        if isinstance(guardados, dict):
            for k, v in guardados.items():
                if k in datos:
                    datos[k] = limpiar_ruta(v) if k in RUTAS_AJUSTES else v
        return datos

    def guardar_ajustes(self, nuevos: dict[str, Any]) -> dict[str, Any]:
        datos = self.ajustes()
        for k, v in (nuevos or {}).items():
            if k in datos:
                datos[k] = limpiar_ruta(v) if k in RUTAS_AJUSTES else str(v).strip()
        escribir_json(self.ruta_ajustes, datos)
        return datos

    def raiz_bids(self) -> Path | None:
        """Raíz del conjunto: la carpeta que contiene a `sourcedata`; None si no está configurada."""
        root = self.ajustes()["study_root"].strip()
        if root == "":
            return None
        ruta = Path(root)
        return ruta.parent if ruta.name == "sourcedata" else ruta

    def sourcedata(self) -> Path | None:
        """La carpeta donde LabRecorder deja las capturas (su Study Root)."""
        root = self.ajustes()["study_root"].strip()
        if root == "":
            return None
        ruta = Path(root)
        return ruta if ruta.name == "sourcedata" else ruta / "sourcedata"

    # -- participantes --------------------------------------------------------------------
    @property
    def ruta_participantes(self) -> Path:
        return self.carpeta / "participantes.json"

    def participantes(self) -> list[dict[str, Any]]:
        datos = leer_json(self.ruta_participantes, [])
        return [p for p in datos if isinstance(p, dict)] if isinstance(datos, list) else []

    def guardar_participante(self, p: dict[str, Any]) -> dict[str, Any]:
        actuales = self.participantes()
        nuevo = normalizar_participante(p, actuales)
        escribir_json(self.ruta_participantes, fusionar(actuales, nuevo))
        raiz = self.raiz_bids()
        if raiz is not None:
            actualizar_participants_tsv(raiz, self.participantes())
        return nuevo

    # -- dimensiones ----------------------------------------------------------------------
    @property
    def ruta_dimensiones(self) -> Path:
        return self.carpeta / "dimensiones.json"

    def dimensiones(self) -> list[dict[str, str]]:
        datos = leer_json(self.ruta_dimensiones, None)
        if datos is None:
            return [dict(d) for d in DIMENSIONES_POR_DEFECTO]
        try:
            return normalizar_dimensiones(datos)
        except ErrorDatos:
            return [dict(d) for d in DIMENSIONES_POR_DEFECTO]

    def guardar_dimensiones(self, lista: Any) -> list[dict[str, str]]:
        limpias = normalizar_dimensiones(lista)
        escribir_json(self.ruta_dimensiones, limpias)
        return limpias
