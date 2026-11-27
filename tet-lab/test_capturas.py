"""Pruebas de capturas.py: el nombre BIDS, la carpeta y la bitácora.

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import json
import tempfile
import unittest
from pathlib import Path

import capturas as cap

BASE = {
    "participante": "P01",
    "sub": "sub-001",
    "ses": 1,
    "run": 1,
    "acq": "quest",
    "modalidad": "eeg",
    "dimensiones": [{"nombre": "Diversión", "pregunta": "¿?", "etiquetaInferior": "Nada", "etiquetaSuperior": "Mucho"}],
}


class Condicion(unittest.TestCase):
    """La condición de los archivos de TET sale del `acq-`, no del participante."""

    def test_sale_del_acq(self):
        self.assertEqual(cap.de_dict({**BASE, "acq": "quest"}).condicion, "RM")
        self.assertEqual(cap.de_dict({**BASE, "acq": "tablet"}).condicion, "Tablet")

    def test_no_la_trae_el_participante(self):
        # Aunque `captura.json` venga de una versión vieja con la condición escrita a mano.
        c = cap.de_dict({**BASE, "acq": "tablet", "condicion": "RM"})
        self.assertEqual(c.condicion, "Tablet")
        self.assertEqual(c.a_dict()["condicion"], "Tablet")


class Etiquetas(unittest.TestCase):
    def test_numeros_a_tres_cifras(self):
        self.assertEqual(cap.etiqueta_num(1), "001")
        self.assertEqual(cap.etiqueta_num("01"), "001")
        self.assertEqual(cap.etiqueta_num("012"), "012")
        self.assertEqual(cap.etiqueta_num(7, ancho=2), "07")

    def test_lo_que_no_es_numero_queda_como_etiqueta_bids(self):
        self.assertEqual(cap.etiqueta_num("P1"), "P1")
        self.assertEqual(cap.etiqueta_num("Niño 3"), "Nino3")
        with self.assertRaises(cap.ErrorCaptura):
            cap.etiqueta_num("  ")

    def test_acepta_el_sub_entero(self):
        # El formulario manda «sub-001»: el prefijo no estorba porque solo se mira el número.
        self.assertEqual(cap.nombre_base("sub-001", 1, "colorquest", "quest", 1, "eeg"),
                         "sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg")


class Nombres(unittest.TestCase):
    def test_nombre_completo(self):
        self.assertEqual(
            cap.nombre_base(1, 1, "colorquest", "quest", 1, "eeg"),
            "sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg",
        )
        self.assertEqual(
            cap.nombre_base(2, 3, "colorquest", "tablet", 12, "beh"),
            "sub-002_ses-003_task-colorquest_acq-tablet_run-012_beh",
        )

    def test_lo_lee_xdf_a_bids(self):
        import xdf_a_bids as xb
        ent = xb.entidades_de(cap.nombre_base(1, 1, "colorquest", "quest", 1, "eeg"))
        self.assertEqual(ent["sub"], "001")
        self.assertEqual(ent["ses"], "001")
        self.assertEqual(ent["acq"], "quest")
        self.assertEqual(ent["run"], "001")
        self.assertEqual(ent["sufijo"], "eeg")

    def test_modalidad_rara(self):
        with self.assertRaises(cap.ErrorCaptura):
            cap.nombre_base(1, 1, "colorquest", "quest", 1, "video")

    def test_carpeta(self):
        self.assertEqual(
            cap.carpeta_relativa(1, 1, "quest", 1, "eeg").as_posix(),
            "sub-001/ses-001/eeg/run-001_acq-quest",
        )


class Runs(unittest.TestCase):
    def test_siguiente_run_cuenta_todas_las_sesiones(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            (raiz / "sub-001/ses-001/eeg/run-001_acq-quest").mkdir(parents=True)
            (raiz / "sub-001/ses-002/beh/run-002_acq-tablet").mkdir(parents=True)
            self.assertEqual(cap.siguiente_run(raiz, 1), 3)
            self.assertEqual(cap.siguiente_run(raiz, 2), 1)
            self.assertEqual(cap.siguiente_run(None, 1), 1)


class Validacion(unittest.TestCase):
    def test_todo_bien(self):
        self.assertEqual(cap.validar(BASE), [])

    def test_lo_que_falta(self):
        faltas = cap.validar({**BASE, "participante": " ", "modalidad": "x", "acq": "visor"})
        self.assertTrue(any("participante" in m for m in faltas))
        self.assertTrue(any("modalidad" in m for m in faltas))
        self.assertTrue(any("condición" in m for m in faltas))

    def test_maximo_seis_dimensiones(self):
        dims = [{"nombre": f"D{i}"} for i in range(7)]
        self.assertTrue(any("más de 6" in m for m in cap.validar({**BASE, "dimensiones": dims})))

    def test_dimensiones_repetidas_o_sin_nombre(self):
        dos = [{"nombre": "Diversión"}, {"nombre": "diversión"}]
        self.assertTrue(any("mismo nombre" in m for m in cap.validar({**BASE, "dimensiones": dos})))
        self.assertTrue(any("sin nombre" in m for m in cap.validar({**BASE, "dimensiones": [{"nombre": ""}]})))
        self.assertTrue(any("al menos una" in m for m in cap.validar({**BASE, "dimensiones": []})))


class CrearYLeer(unittest.TestCase):
    def test_crea_la_carpeta_y_la_bitacora(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            c = cap.crear(raiz, BASE)
            carpeta = c.carpeta(raiz)
            self.assertTrue(carpeta.is_dir())
            self.assertEqual(carpeta.relative_to(raiz).as_posix(), "sub-001/ses-001/eeg/run-001_acq-quest")
            guardado = json.loads((carpeta / cap.ARCHIVO_CAPTURA).read_text(encoding="utf-8"))
            self.assertEqual(guardado["nombre"], "sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg")
            self.assertEqual(guardado["participante"], "P01")
            self.assertEqual(len(guardado["bitacora"]), 1)

            otra = cap.leer(carpeta)
            self.assertEqual(otra.nombre, c.nombre)
            self.assertEqual(otra.dimensiones, c.dimensiones)
            self.assertIsNone(otra.duracion_s())

    def test_no_sobrescribe(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            c = cap.crear(raiz, BASE)
            c.ruta_xdf(raiz).write_text("xdf", encoding="utf-8")
            previa = cap.vista_previa(raiz, BASE)
            self.assertTrue(previa["existe"])
            self.assertTrue(any("Ya hay una captura" in m for m in previa["errores"]))
            self.assertEqual(previa["run_libre"], 2)
            with self.assertRaises(cap.ErrorCaptura):
                cap.crear(raiz, BASE)

    def test_duracion_de_la_grabacion(self):
        c = cap.de_dict({"sub": 1, "ses": 1, "run": 1, "acq": "quest", "modalidad": "eeg",
                         "inicio_lsl_s": 1532.4, "fin_lsl_s": 2732.4})
        self.assertAlmostEqual(c.duracion_s(), 1200.0, places=3)

    def test_listar(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            cap.crear(raiz, BASE)
            cap.crear(raiz, {**BASE, "run": 2})
            lista = cap.listar(raiz)
            self.assertEqual(len(lista), 2)
            self.assertTrue(all("carpeta" in c for c in lista))
            self.assertFalse(lista[0]["tiene_xdf"])
            self.assertEqual(cap.listar(None), [])

    def test_sin_study_root_no_se_puede(self):
        previa = cap.vista_previa(None, BASE)
        self.assertTrue(any("Study Root" in m for m in previa["errores"]))


if __name__ == "__main__":
    unittest.main()
