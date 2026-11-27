"""Pruebas de config_tet.py: el archivo que se lleva a la tablet (SPEC-tet §6).

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import json
import tempfile
import unittest
from pathlib import Path

import capturas as cap
import config_tet as ct

DIMS = [
    {"nombre": "Diversión", "pregunta": "¿Cuánto te estabas divirtiendo?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
    {"nombre": "Esfuerzo", "pregunta": "¿Cuánto esfuerzo hacías?",
     "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo"},
]

MARCADORES = [
    {"t": 420.5, "etiqueta": "Nivel 2", "icono": "🚩"},
    {"t": 0, "etiqueta": "Empezaste a jugar", "icono": "🚩"},
]


def captura(**extra) -> cap.Captura:
    datos = {
        "sub": "001", "ses": "001", "run": "001", "acq": "quest", "modalidad": "eeg",
        "participante": "P01", "dimensiones": DIMS,
        "inicio_lsl_s": 1532.4, "fin_lsl_s": 2732.4,
        "creada": "2026-11-26T09:30:00-05:00",
    }
    datos.update(extra)
    return cap.de_dict(datos)


class Nombre(unittest.TestCase):
    def test_nombre_del_archivo(self):
        self.assertEqual(ct.nombre_archivo("P01", "1", "1"), "tet_P01_ses-001_run-001.json")
        self.assertEqual(ct.nombre_archivo("Niño 3", "2", "12"), "tet_Ni_o_3_ses-002_run-012.json")

    def test_resolucion_sugerida(self):
        self.assertEqual(ct.resolucion_sugerida(600), 1.0)
        self.assertEqual(ct.resolucion_sugerida(20 * 60), 1.0)
        self.assertEqual(ct.resolucion_sugerida(25 * 60), 5.0)
        self.assertEqual(ct.resolucion_sugerida(60 * 60), 10.0)


class Marcadores(unittest.TestCase):
    def test_ordena_y_descarta_los_de_afuera(self):
        limpios, avisos = ct.limpiar_marcadores(
            [*MARCADORES, {"t": 5000, "etiqueta": "Tarde"}, {"t": "x", "etiqueta": "Mal"}], 1200)
        self.assertEqual([m["t"] for m in limpios], [0, 420.5])
        self.assertTrue(any("fuera de la sesión" in a for a in avisos))

    def test_avisa_con_mas_de_doce(self):
        muchos = [{"t": i * 10, "etiqueta": f"M{i}"} for i in range(13)]
        _, avisos = ct.limpiar_marcadores(muchos, 1200)
        self.assertTrue(any("no caben" in a for a in avisos))

    def test_sin_icono_no_escribe_la_clave(self):
        limpios, _ = ct.limpiar_marcadores([{"t": 1, "etiqueta": "Algo"}], 10)
        self.assertNotIn("icono", limpios[0])


class Preparar(unittest.TestCase):
    def test_archivo_completo(self):
        r = ct.preparar(captura(), MARCADORES)
        self.assertEqual(r["errores"], [])
        c = r["config"]
        self.assertEqual(c["version"], ct.VERSION)
        self.assertEqual(c["app"], "tet")
        self.assertEqual(c["participante"], "P01")
        self.assertEqual(c["condicion"], "RM")  # sale del acq- de la captura
        self.assertEqual(c["sesion"]["id"], "sub-001_ses-001_run-001")
        self.assertAlmostEqual(c["sesion"]["duracion_s"], 1200.0)
        self.assertAlmostEqual(c["sesion"]["inicio_lsl_s"], 1532.4)
        self.assertAlmostEqual(c["sesion"]["fin_lsl_s"], 2732.4)
        self.assertEqual(c["sesion"]["inicio_local"], "2026-11-26T09:30:00-05:00")
        self.assertEqual([m["etiqueta"] for m in c["marcadores"]], ["Empezaste a jugar", "Nivel 2"])
        self.assertEqual(len(c["dimensiones"]), 2)
        self.assertEqual(c["resolucion_s"], 1.0)  # 20 minutos justos: todavía no pasa de 20
        self.assertTrue(c["practica"])

    def test_duracion_corregida_a_mano_avisa_de_la_escala(self):
        r = ct.preparar(captura(), MARCADORES, duracion_s=600)
        self.assertEqual(r["errores"], [])
        self.assertEqual(r["config"]["sesion"]["duracion_s"], 600.0)
        self.assertTrue(any("escala" in a for a in r["avisos"]))

    def test_sin_duracion_no_se_escribe(self):
        r = ct.preparar(captura(inicio_lsl_s=None, fin_lsl_s=None), MARCADORES)
        self.assertTrue(any("duración" in e for e in r["errores"]))

    def test_sin_lsl_pero_con_duracion_a_mano(self):
        r = ct.preparar(captura(inicio_lsl_s=None, fin_lsl_s=None), MARCADORES, duracion_s=900)
        self.assertEqual(r["errores"], [])
        self.assertIsNone(r["config"]["sesion"]["inicio_lsl_s"])
        self.assertTrue(any("tiempo_lsl_s" in a for a in r["avisos"]))

    def test_sin_dimensiones_ni_participante(self):
        r = ct.preparar(captura(dimensiones=[], participante=" "), MARCADORES)
        self.assertTrue(any("dimensiones" in e for e in r["errores"]))
        self.assertTrue(any("participante" in e for e in r["errores"]))

    def test_demasiadas_dimensiones(self):
        dims = [{"nombre": f"D{i}", "pregunta": "¿?", "etiquetaInferior": "a", "etiquetaSuperior": "b"} for i in range(7)]
        r = ct.preparar(captura(dimensiones=dims), MARCADORES)
        self.assertTrue(any("más de 6" in e for e in r["errores"]))

    def test_sin_marcadores_avisa(self):
        r = ct.preparar(captura(), [])
        self.assertEqual(r["errores"], [])
        self.assertTrue(any("solo con la escala" in a for a in r["avisos"]))

    def test_la_condicion_sale_del_acq(self):
        c = ct.preparar(captura(acq="tablet"), MARCADORES)["config"]
        self.assertEqual(c["condicion"], "Tablet")


class Escribir(unittest.TestCase):
    def test_escribe_sin_bom_y_se_vuelve_a_leer(self):
        with tempfile.TemporaryDirectory() as d:
            r = ct.preparar(captura(), MARCADORES)
            ruta = ct.escribir(Path(d), r["config"])
            self.assertEqual(ruta.name, "tet_P01_ses-001_run-001.json")
            crudo = ruta.read_bytes()
            self.assertFalse(crudo.startswith(b"\xef\xbb\xbf"))
            self.assertNotIn(b"\r", crudo)  # saltos de línea «\n», como el JSON de la app
            vuelta = json.loads(ruta.read_text(encoding="utf-8"))
            self.assertEqual(vuelta["app"], "tet")
            self.assertEqual(vuelta["marcadores"][0]["etiqueta"], "Empezaste a jugar")


class TraerLasTrazas(unittest.TestCase):
    """`traer_de_tablet`: los archivos que exportó la app de TET van a `traces/`."""

    def test_nombre_base(self):
        self.assertEqual(ct.nombre_base_trazas("P001", "Tablet"), "TET_P001_Tablet_")
        self.assertEqual(ct.nombre_base_trazas("Niño 3", "RM"), "TET_Nino_3_RM_")

    def runner(self, listado, destino_escribe=None):
        """ADB de mentira: responde al `stat` del listado y copia escribiendo el archivo."""
        def run(args):
            if args[0] == "devices":
                return 0, "List of devices attached\nR52T905R69N  device model:SM_P613\n"
            if args[0] == "shell" and args[1].startswith("stat"):
                return 0, listado
            if args[0] == "pull":
                destino = Path(args[2])
                destino.parent.mkdir(parents=True, exist_ok=True)
                destino.write_text("x" * 7, encoding="utf-8")
                if destino_escribe is not None:
                    destino_escribe.append(args[1])
                return 0, "1 file pulled"
            return 0, ""
        return run

    def test_trae_los_cuatro_archivos(self):
        base = "/sdcard/Download/TET_P001_Tablet_2026-11-26-19-30"
        listado = "\n".join(
            f"7 1764200000 {base}{sufijo}"
            for sufijo in ("_10hz.csv", "_ventanas.csv", "_toques.csv", ".json")
        )
        traidos = []
        with tempfile.TemporaryDirectory() as d:
            captura = cap.de_dict({"sub": "001", "ses": "001", "run": "001", "acq": "tablet",
                                   "modalidad": "beh", "participante": "P001"})
            r = ct.traer_de_tablet(captura, Path(d), run=self.runner(listado, traidos))
            self.assertEqual(len(r["archivos"]), 4)
            self.assertTrue(r["carpeta"].endswith("traces"))
            for nombre in r["archivos"]:
                self.assertTrue((Path(d) / "traces" / nombre).is_file())
            # Se piden solo los de este participante y esta condición.
            self.assertTrue(all("TET_P001_Tablet_" in ruta for ruta in traidos))

    def test_sin_archivos_dice_que_hacer(self):
        with tempfile.TemporaryDirectory() as d:
            captura = cap.de_dict({"sub": "001", "ses": "001", "run": "001", "acq": "tablet",
                                   "modalidad": "beh", "participante": "P001"})
            with self.assertRaises(ct.ErrorConfig) as e:
                ct.traer_de_tablet(captura, Path(d), run=self.runner(""))
            self.assertIn("TET_P001_Tablet_", str(e.exception))
            self.assertIn("pantalla final", str(e.exception))


class Tablet(unittest.TestCase):
    def test_copia_con_adb(self):
        llamadas = []

        def run(args):
            llamadas.append(args)
            if args[0] == "devices":
                return 0, "List of devices attached\nR5CT12345\tdevice\n"
            return 0, "1 file pushed"

        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "tet_P01_ses-001_run-001.json"
            ruta.write_text("{}", encoding="utf-8")
            remoto = ct.enviar_a_tablet(ruta, run=run)
            self.assertEqual(remoto, "/sdcard/Download/tet_P01_ses-001_run-001.json")
            self.assertEqual(llamadas[-1][:2], ["push", str(ruta)])

    def test_sin_tablet_dice_que_hacer(self):
        def run(args):
            return 0, "List of devices attached\n\n"

        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "x.json"
            ruta.write_text("{}", encoding="utf-8")
            with self.assertRaises(ct.ErrorConfig) as e:
                ct.enviar_a_tablet(ruta, run=run)
            self.assertIn("tablet", str(e.exception))

    def test_archivo_que_no_existe(self):
        with self.assertRaises(ct.ErrorConfig):
            ct.enviar_a_tablet(Path("no_existe.json"), run=lambda args: (0, ""))


if __name__ == "__main__":
    unittest.main()
