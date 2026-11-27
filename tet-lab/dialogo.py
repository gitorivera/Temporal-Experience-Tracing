#!/usr/bin/env python3
"""Abre el cuadro de diálogo de Windows para elegir un archivo o una carpeta.

Se ejecuta **como proceso aparte** (lo lanza `servidor.py` cuando se toca «Buscar…»): Tk no se
lleva bien con los hilos del servidor, y así un diálogo colgado no se lleva por delante a la
página. Escribe la ruta elegida en la salida estándar; si se cancela, no escribe nada.

    python dialogo.py archivo --titulo "LabRecorderCLI.exe" --filtro "Programas|*.exe"
    python dialogo.py carpeta --titulo "Carpeta sourcedata" --desde "C:/datos"
"""
from __future__ import annotations

import argparse
import sys


def elegir(que: str, titulo: str, desde: str = "", filtro: str = "") -> str:
    """La ruta que elija el investigador, o «» si cancela."""
    import tkinter as tk
    from tkinter import filedialog

    raiz = tk.Tk()
    raiz.withdraw()
    # Sin esto el diálogo se abre detrás del navegador y parece que no pasó nada.
    raiz.attributes("-topmost", True)
    raiz.lift()
    raiz.focus_force()
    raiz.update()
    try:
        if que == "carpeta":
            ruta = filedialog.askdirectory(title=titulo, initialdir=desde or None, mustexist=True)
        else:
            tipos = []
            for parte in filtro.split(";"):
                if "|" in parte:
                    nombre, patron = parte.split("|", 1)
                    tipos.append((nombre, patron))
            tipos.append(("Todos los archivos", "*.*"))
            ruta = filedialog.askopenfilename(title=titulo, initialdir=desde or None, filetypes=tipos)
    finally:
        raiz.destroy()
    return str(ruta or "")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Elegir un archivo o una carpeta con el diálogo del sistema.")
    p.add_argument("que", choices=("archivo", "carpeta"))
    p.add_argument("--titulo", default="Elegir")
    p.add_argument("--desde", default="", help="carpeta donde abrirlo")
    p.add_argument("--filtro", default="", help="«Nombre|*.ext» separados por «;» (solo para archivo)")
    args = p.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ruta = elegir(args.que, args.titulo, args.desde, args.filtro)
    if ruta:
        print(ruta)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
