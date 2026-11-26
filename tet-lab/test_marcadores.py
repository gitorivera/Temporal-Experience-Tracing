"""Pruebas de marcadores.py: de los eventos del juego a los marcadores del eje (SPEC-tet-lab §7).

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import json
import tempfile
import unittest
from pathlib import Path

import marcadores as mk

# Una partida como las de verdad, en tiempo de LSL (la grabación empezó en 1000).
PARTIDA = [
    (1000.5, "sync_1"),
    (1010.0, "inicio partida"),
    (1012.0, "acierto objetivo 1"),
    (1014.0, "acierto objetivo 2"),
    (1016.0, "acierto objetivo 3"),
    (1020.0, "error objetivo 2"),
    (1025.0, "premio puntos 50"),
    (1030.0, "inicio nivel 2"),
    (1040.0, "acierto objetivo 3"),
    (1060.0, "fin partida"),
    (1061.0, "sync_2"),
]

BIDS = Path(__file__).resolve().parent.parent / "test_files" / "bids" / "sourcedata"


class Etiquetas(unittest.TestCase):
    def test_normalizar(self):
        self.assertEqual(mk.normalizar("  Inicio NIVEL 2 "), "inicio nivel 2")

    def test_objetivo_y_acierto(self):
        self.assertEqual(mk.objetivo_de("acierto objetivo 3"), 3)
        self.assertIsNone(mk.objetivo_de("acierto"))
        self.assertTrue(mk.es_acierto("Aciertos"))
        self.assertFalse(mk.es_acierto("error objetivo 3"))

    def test_iconos_como_en_la_app(self):
        self.assertEqual(mk.icono_para("acierto objetivo 3"), "⭐")
        self.assertEqual(mk.icono_para("premio puntos 50"), "🎁")
        self.assertEqual(mk.icono_para("inicio nivel 2"), "🚩")
        self.assertEqual(mk.icono_para("fin partida"), "🏁")
        self.assertEqual(mk.icono_para("algo raro"), "◆")

    def test_etiquetas_para_el_nino(self):
        self.assertEqual(mk.etiqueta_amable("inicio partida"), "Empezaste a jugar")
        self.assertEqual(mk.etiqueta_amable("inicio nivel 2"), "Nivel 2")
        self.assertEqual(mk.etiqueta_amable("inicio nivel"), "Nivel nuevo")
        self.assertEqual(mk.etiqueta_amable("acierto objetivo 3"), "Tres seguidas")
        self.assertEqual(mk.etiqueta_amable("premio puntos 50"), "Premio")
        self.assertEqual(mk.etiqueta_amable("fin partida"), "Fin del juego")
        self.assertEqual(mk.etiqueta_amable("otra cosa"), "Otra cosa")


class Filtro(unittest.TestCase):
    def test_solo_lo_que_ve_el_nino(self):
        vistos = mk.del_nino(PARTIDA)
        self.assertEqual([e for _, e in vistos],
                         ["inicio partida", "acierto objetivo 3", "premio puntos 50",
                          "inicio nivel 2", "acierto objetivo 3"])

    def test_sin_numero_de_objetivo_se_muestran_todos_los_aciertos(self):
        otros = [(1.0, "acierto"), (2.0, "acierto"), (3.0, "error")]
        self.assertEqual(len(mk.del_nino(otros)), 2)

    def test_ni_sync_ni_fin(self):
        etiquetas = [e for _, e in mk.del_nino(PARTIDA)]
        self.assertNotIn("sync_1", etiquetas)
        self.assertNotIn("fin partida", etiquetas)


class Proponer(unittest.TestCase):
    def test_tiempos_en_segundos_de_la_sesion(self):
        r = mk.proponer(PARTIDA, inicio_lsl_s=1000.0, duracion_s=120.0)
        ms = r["marcadores"]
        self.assertEqual([m["t"] for m in ms], [10.0, 16.0, 25.0, 30.0, 40.0])
        self.assertEqual(ms[0]["etiqueta"], "Empezaste a jugar")
        self.assertEqual(ms[1]["etiqueta"], "Tres seguidas")
        self.assertEqual(ms[0]["original"], "inicio partida")
        self.assertEqual(r["avisos"], [])

    def test_los_de_afuera_se_descartan(self):
        r = mk.proponer(PARTIDA, inicio_lsl_s=1000.0, duracion_s=20.0)
        self.assertEqual([m["t"] for m in r["marcadores"]], [10.0, 16.0])
        self.assertTrue(any("fuera de la sesión" in a for a in r["avisos"]))

    def test_avisa_con_mas_de_doce(self):
        muchos = [(1000.0 + i, "premio") for i in range(13)]
        r = mk.proponer(muchos, 1000.0, 120.0)
        self.assertTrue(any("no caben" in a for a in r["avisos"]))

    def test_sin_eventos_del_nino(self):
        r = mk.proponer([(1001.0, "error objetivo 1")], 1000.0, 60.0)
        self.assertEqual(r["marcadores"], [])
        self.assertTrue(any("escala de minutos" in a for a in r["avisos"]))

    def test_junta_los_del_mismo_instante(self):
        # Cada combo trae su premio en el mismo segundo: en el eje son un solo momento.
        r = mk.proponer(PARTIDA, inicio_lsl_s=1000.0, duracion_s=120.0)
        self.assertEqual([m["t"] for m in r["marcadores"]], [10.0, 16.0, 25.0, 30.0, 40.0])
        juntados = mk.proponer([(1000.0, "acierto objetivo 3"), (1000.2, "premio puntos 10"),
                                (1010.0, "inicio nivel 2")], 1000.0, 60.0)
        self.assertEqual([m["t"] for m in juntados["marcadores"]], [0.0, 10.0])
        self.assertEqual(juntados["marcadores"][0]["juntos"], 2)
        self.assertTrue(any("menos de 1 s" in a for a in juntados["avisos"]))

    def test_maximo_reparte_por_el_eje(self):
        eventos = [(1000.0 + i * 5, "premio") for i in range(20)]
        r = mk.proponer(eventos, 1000.0, 120.0, maximo=5)
        ts = [m["t"] for m in r["marcadores"]]
        self.assertEqual(len(ts), 5)
        self.assertEqual(ts[0], 0.0)
        self.assertEqual(ts[-1], 95.0)
        self.assertEqual(ts, sorted(ts))
        self.assertTrue(any("repartidos" in a for a in r["avisos"]))

    def test_repartidos_no_quita_de_menos(self):
        ms = [{"t": float(i)} for i in range(5)]
        self.assertEqual(len(mk.repartidos(ms, 10)), 5)
        self.assertEqual(len(mk.repartidos(ms, 0)), 5)
        self.assertEqual(mk.repartidos(ms, 1), [{"t": 0.0}])
        self.assertEqual([m["t"] for m in mk.repartidos(ms, 2)], [0.0, 4.0])

    def test_tramo_del_juego(self):
        self.assertEqual(mk.tramo(PARTIDA), (1000.5, 1061.0))
        self.assertIsNone(mk.tramo([]))


class Ndjson(unittest.TestCase):
    def escribir(self, carpeta: Path, lineas) -> Path:
        ruta = carpeta / "events_P01_20261126.ndjson"
        ruta.write_text("\n".join(json.dumps(l, ensure_ascii=False) for l in lineas) + "\n", encoding="utf-8")
        return ruta

    def test_lee_las_claves_habituales(self):
        with tempfile.TemporaryDirectory() as d:
            ruta = self.escribir(Path(d), [
                {"lsl": 1010.0, "evento": "inicio partida"},
                {"t_lsl": 1016.0, "label": "acierto objetivo 3"},
                {"time": 1025.0, "tipo": "premio puntos 50"},
            ])
            eventos = mk.eventos_ndjson(ruta)
            self.assertEqual(len(eventos), 3)
            self.assertEqual(eventos[0], (1010.0, "inicio partida"))

    def test_aguanta_basura(self):
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d) / "x.ndjson"
            ruta.write_text('{"lsl": 1, "evento": "a"}\nesto no es json\n[]\n{"evento": "sin tiempo"}\n\n',
                            encoding="utf-8")
            self.assertEqual(mk.eventos_ndjson(ruta), [(1.0, "a")])

    def test_de_la_captura_con_ndjson(self):
        with tempfile.TemporaryDirectory() as d:
            carpeta = Path(d)
            self.escribir(carpeta, [{"lsl": 1010.0, "evento": "inicio partida"},
                                    {"lsl": 1030.0, "evento": "inicio nivel 2"}])
            r = mk.de_la_captura(carpeta, 1000.0, 120.0)
            self.assertTrue(r["origen"].endswith(".ndjson"))
            self.assertEqual([m["t"] for m in r["marcadores"]], [10.0, 30.0])
            self.assertEqual(r["tramo"], {"desde": 10.0, "hasta": 30.0})

    def test_sin_fuente(self):
        with tempfile.TemporaryDirectory() as d:
            r = mk.de_la_captura(Path(d), 1000.0, 120.0)
            self.assertEqual(r["marcadores"], [])
            self.assertTrue(any("No hay XDF ni NDJSON" in a for a in r["avisos"]))

    def test_sin_tiempos_todavia(self):
        with tempfile.TemporaryDirectory() as d:
            self.escribir(Path(d), [{"lsl": 1010.0, "evento": "inicio partida"}])
            r = mk.de_la_captura(Path(d), None, None)
            self.assertEqual(r["marcadores"], [])
            self.assertTrue(any("Faltan los tiempos" in a for a in r["avisos"]))


class ConUnXdfDeVerdad(unittest.TestCase):
    """El XDF de la captura de prueba del conjunto BIDS, si está en este computador."""

    def setUp(self):
        xdfs = sorted(BIDS.rglob("*.xdf")) if BIDS.exists() else []
        if not xdfs:
            self.skipTest("no hay XDF de prueba en test_files/bids")
        self.xdf = xdfs[0]

    def test_lee_los_eventos_del_juego(self):
        eventos = mk.eventos_xdf(self.xdf)
        self.assertGreater(len(eventos), 0)
        self.assertTrue(all(isinstance(t, float) and isinstance(e, str) for t, e in eventos))
        # Vienen ordenados por tiempo.
        self.assertEqual([t for t, _ in eventos], sorted(t for t, _ in eventos))

    def test_propone_marcadores_de_esa_partida(self):
        eventos = mk.eventos_xdf(self.xdf)
        t0, t1 = mk.tramo(eventos)
        r = mk.proponer(eventos, inicio_lsl_s=t0, duracion_s=t1 - t0)
        for m in r["marcadores"]:
            self.assertGreaterEqual(m["t"], 0)
            self.assertLessEqual(m["t"], t1 - t0)
            self.assertNotEqual(m["etiqueta"], "")


if __name__ == "__main__":
    unittest.main()
