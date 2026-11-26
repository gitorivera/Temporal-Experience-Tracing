"""Pruebas de lsl.py: los streams esperados y el manejo de LabRecorderCLI, con un proceso falso.

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import tempfile
import unittest
from pathlib import Path

import lsl


class ProcesoFalso:
    """Lo mínimo de subprocess.Popen que usa Grabacion."""

    def __init__(self, salida=(), sordo=False):
        self.lineas = list(salida)
        self.sordo = sordo          # no hace caso al Enter: hay que terminarlo
        self.escrito = []
        self.codigo = None
        self.terminado = False
        self.matado = False
        self.stdin = self
        self.stdout = iter(self.lineas)

    # -- stdin --
    def write(self, texto):
        self.escrito.append(texto)
        if not self.sordo:
            self.codigo = 0
        return len(texto)

    def flush(self):
        pass

    # -- proceso --
    def poll(self):
        return self.codigo

    def wait(self, timeout=None):
        if self.codigo is None:
            raise TimeoutError("sigue andando")
        return self.codigo

    def terminate(self):
        self.terminado = True
        self.codigo = -1

    def kill(self):  # pragma: no cover - solo si terminate no basta
        self.matado = True
        self.codigo = -9


def grabacion(tmp: Path, proceso: ProcesoFalso, reloj=None, exe=None, nombre="captura.xdf"):
    exe = exe if exe is not None else tmp / "LabRecorderCLI.exe"
    if isinstance(exe, Path) and not exe.exists():
        exe.write_text("", encoding="utf-8")
    tiempos = iter([1000.0, 1200.5]) if reloj is None else reloj
    return lsl.Grabacion(str(exe), tmp / nombre, ["name='JuegoEventos'"],
                         abrir=lambda cmd: proceso, reloj=lambda: next(tiempos, 1200.5))


class Streams(unittest.TestCase):
    def test_esperados_segun_la_modalidad(self):
        con_gorro = lsl.esperados("eeg")
        self.assertEqual(len(con_gorro), 2)
        self.assertEqual(con_gorro[0]["consulta"], "name='JuegoEventos'")
        self.assertEqual(con_gorro[1]["consulta"], "type='EEG'")
        self.assertEqual(len(lsl.esperados("beh")), 1)

    def test_revisar_dice_cuales_faltan(self):
        vistos = [{"nombre": "JuegoEventos", "tipo": "Markers"}, {"nombre": "ColorQuestMarkers", "tipo": "Markers"}]
        r = lsl.revisar(vistos, "eeg")
        self.assertEqual(r["faltan"], ["EEG (tipo EEG)"])
        self.assertTrue(r["esperados"][0]["hay"])
        self.assertEqual(lsl.revisar(vistos, "beh")["faltan"], [])
        self.assertEqual(lsl.revisar([], "beh")["faltan"], ["JuegoEventos"])

    def test_revisar_encuentra_el_eeg_por_tipo(self):
        vistos = [{"nombre": "OpenBCI_EEG", "tipo": "eeg"}]
        self.assertEqual(lsl.revisar(vistos, "eeg")["faltan"], ["JuegoEventos"])

    def test_comando(self):
        cmd = lsl.comando("C:/LabRecorderCLI.exe", Path("C:/x/sub-001_eeg.xdf"), ["name='JuegoEventos'"])
        self.assertEqual(cmd[0], "C:/LabRecorderCLI.exe")
        self.assertTrue(cmd[1].endswith("sub-001_eeg.xdf"))
        self.assertEqual(cmd[2], "name='JuegoEventos'")


class Grabar(unittest.TestCase):
    def test_empieza_y_para(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            proc = ProcesoFalso(salida=["Recording...\n", "Opened 2 streams\n"])
            g = grabacion(tmp, proc)
            g.empezar()
            self.assertTrue(g.viva)
            self.assertEqual(g.inicio_lsl_s, 1000.0)
            g.parar()
            self.assertFalse(g.viva)
            self.assertEqual(g.fin_lsl_s, 1200.5)
            self.assertAlmostEqual(g.duracion_s, 200.5, places=3)
            self.assertEqual(proc.escrito, ["\n"])  # el Enter que le pide parar
            self.assertIn("Recording...", g.estado()["lineas"])

    def test_si_no_hace_caso_se_termina(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            proc = ProcesoFalso(sordo=True)
            g = grabacion(tmp, proc)
            g.empezar()
            g.parar(espera=0.01)
            self.assertTrue(proc.terminado)
            self.assertFalse(g.viva)

    def test_no_sobrescribe(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            (tmp / "captura.xdf").write_text("ya estaba", encoding="utf-8")
            g = grabacion(tmp, ProcesoFalso())
            with self.assertRaises(lsl.ErrorLsl) as e:
                g.empezar()
            self.assertIn("no sobrescribe", str(e.exception))

    def test_sin_labrecorder(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            with self.assertRaises(lsl.ErrorLsl) as vacio:
                grabacion(tmp, ProcesoFalso(), exe="").empezar()
            self.assertIn("Falta la ruta", str(vacio.exception))
            with self.assertRaises(lsl.ErrorLsl) as mal:
                grabacion(tmp, ProcesoFalso(), exe="C:/no/esta.exe").empezar()
            self.assertIn("No está LabRecorderCLI", str(mal.exception))

    def test_no_se_empieza_dos_veces_ni_se_para_sin_empezar(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            g = grabacion(tmp, ProcesoFalso())
            with self.assertRaises(lsl.ErrorLsl):
                g.parar()
            g.empezar()
            with self.assertRaises(lsl.ErrorLsl):
                g.empezar()
            g.parar()

    def test_estado_para_la_pantalla(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            g = grabacion(tmp, ProcesoFalso())
            g.empezar()
            (tmp / "captura.xdf").write_bytes(b"x" * 1234)
            e = g.estado()
            self.assertTrue(e["viva"])
            self.assertEqual(e["tamano"], 1234)
            self.assertEqual(e["inicio_lsl_s"], 1000.0)
            g.parar()


class Reloj(unittest.TestCase):
    def test_el_reloj_de_lsl_avanza(self):
        # pylsl está instalado en el PC de la captura; si no, se avisa y se escriben a mano.
        if not lsl.hay_pylsl():
            self.skipTest("sin pylsl")
        a = lsl.local_clock()
        self.assertIsNotNone(a)
        self.assertGreater(lsl.local_clock(), 0)


if __name__ == "__main__":
    unittest.main()
