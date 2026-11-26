"""Pruebas de tareas.py: los pasos de «al terminar» que corren en segundo plano.

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import tempfile
import time
import unittest
from pathlib import Path

import tareas as tr


def esperar(tarea: tr.Tarea, segundos: float = 10.0) -> tr.Tarea:
    """Espera a que la tarea termine (las pruebas no deben quedarse colgadas)."""
    limite = time.time() + segundos
    while tarea.viva and time.time() < limite:
        time.sleep(0.01)
    return tarea


class Registro(unittest.TestCase):
    def test_lanza_y_guarda_lo_que_dijo(self):
        tareas = tr.Tareas()
        t = tareas.lanzar("prueba", lambda log: (log("hola"), log("mundo"), {"ok": True})[-1])
        esperar(t)
        self.assertFalse(t.viva)
        self.assertEqual(t.lineas, ["hola", "mundo"])
        self.assertEqual(t.resultado, {"ok": True})
        self.assertIsNone(t.error)
        self.assertEqual(tareas.ver(t.id).id, t.id)
        self.assertIsNone(tareas.ver("99"))

    def test_si_falla_queda_el_mensaje(self):
        tareas = tr.Tareas()

        def revienta(log):
            log("empezando")
            raise RuntimeError("se cayó el cable")

        t = esperar(tareas.lanzar("prueba", revienta))
        self.assertIn("se cayó el cable", t.error)
        self.assertIn("empezando", t.lineas)
        self.assertFalse(t.viva)

    def test_cada_tarea_tiene_su_numero(self):
        tareas = tr.Tareas()
        a = tareas.lanzar("a", lambda log: {})
        b = tareas.lanzar("b", lambda log: {})
        self.assertNotEqual(a.id, b.id)
        esperar(a)
        esperar(b)

    def test_estado_para_la_pantalla(self):
        tareas = tr.Tareas()
        t = esperar(tareas.lanzar("prueba", lambda log: (log("x"), {"n": 1})[-1]))
        e = t.estado()
        self.assertEqual(e["tipo"], "prueba")
        self.assertEqual(e["lineas"], ["x"])
        self.assertEqual(e["resultado"], {"n": 1})


class Salida(unittest.TestCase):
    def test_recoge_lo_que_imprimen_los_scripts(self):
        lineas = []
        salida = tr._Salida(lineas.append)
        salida.write("una línea\ny me")
        salida.write("dia\n")
        salida.write("sin salto")
        salida.flush()
        self.assertEqual(lineas, ["una línea", "y media", "sin salto"])


class Integridad(unittest.TestCase):
    def test_deja_el_informe_en_la_carpeta(self):
        with tempfile.TemporaryDirectory() as d:
            carpeta = Path(d)
            lineas = []
            r = tr.integridad(carpeta, lineas.append)
            informe = carpeta / "integridad.txt"
            self.assertTrue(informe.is_file())
            texto = informe.read_text(encoding="utf-8")
            self.assertIn("Resumen:", texto)
            # Una carpeta vacía son puros avisos: no hay XDF, ni video, ni TET.
            self.assertGreater(r["avisos"], 0)
            self.assertIn("Integridad de la captura", "\n".join(lineas))


class Video(unittest.TestCase):
    def test_sin_aparato_conectado_falla_con_su_mensaje(self):
        with tempfile.TemporaryDirectory() as d:
            lineas = []
            with self.assertRaises(RuntimeError):
                # Un ADB que no ve ningún dispositivo.
                tr.traer_video(Path(d), "quest", lineas.append,
                               run=lambda args: (0, "List of devices attached\n\n"))
            self.assertTrue(any("Quest" in l for l in lineas))

    def test_la_tablet_usa_su_propio_perfil(self):
        with tempfile.TemporaryDirectory() as d:
            lineas = []
            with self.assertRaises(RuntimeError):
                tr.traer_video(Path(d), "tablet", lineas.append,
                               run=lambda args: (0, "List of devices attached\n\n"))
            self.assertTrue(any("tablet" in l for l in lineas))


if __name__ == "__main__":
    unittest.main()
