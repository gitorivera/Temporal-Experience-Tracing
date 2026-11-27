"""Pruebas de almacen.py: participantes, dimensiones, ajustes y participants.tsv.

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import json
import tempfile
import unittest
from pathlib import Path

import almacen as al

COLUMNAS = ["participant_id", "age", "sex", "handedness", "order", "awareness"]


def tsv_vacio(raiz: Path) -> Path:
    ruta = raiz / al.PARTICIPANTS_TSV
    ruta.write_text("\t".join(COLUMNAS) + "\n", encoding="utf-8")
    return ruta


class Bids(unittest.TestCase):
    def test_siguiente_bids(self):
        self.assertEqual(al.siguiente_bids([]), "sub-001")
        self.assertEqual(al.siguiente_bids([{"bids": "sub-001"}, {"bids": "sub-004"}]), "sub-005")

    def test_codigo_limpio(self):
        self.assertEqual(al.codigo_limpio("Niño 3"), "Nino_3")
        self.assertEqual(al.codigo_limpio("  P01  "), "P01")


class Participantes(unittest.TestCase):
    def test_pone_el_bids_que_sigue(self):
        p = al.normalizar_participante({"codigo": "P02"}, [{"codigo": "P01", "bids": "sub-001"}])
        self.assertEqual(p["bids"], "sub-002")
        self.assertEqual(p["orden"], "n/a")
        self.assertFalse(p["archivado"])

    def test_no_admite_codigos_repetidos(self):
        otros = [{"codigo": "P01", "bids": "sub-001"}]
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_participante({"codigo": "p01"}, otros)
        # El mismo participante sí se puede volver a guardar.
        p = al.normalizar_participante({"codigo": "P01", "bids": "sub-001", "notas": "zurdo"}, otros)
        self.assertEqual(p["notas"], "zurdo")

    def test_campos_con_valores_raros(self):
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_participante({"codigo": ""}, [])
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_participante({"codigo": "P1", "awareness": "quizá"}, [])
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_participante({"codigo": "P1", "orden": "al revés"}, [])
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_participante({"codigo": "P1", "bids": "P1"}, [])

    def test_fusionar_reemplaza_y_nunca_borra(self):
        lista = [{"bids": "sub-001", "codigo": "P01"}, {"bids": "sub-002", "codigo": "P02"}]
        nueva = al.fusionar(lista, {"bids": "sub-001", "codigo": "P01", "notas": "x"})
        self.assertEqual(len(nueva), 2)
        self.assertEqual(nueva[0]["notas"], "x")
        self.assertEqual(len(al.fusionar(lista, {"bids": "sub-003", "codigo": "P03"})), 3)


class ParticipantsTsv(unittest.TestCase):
    def test_agrega_filas_y_respeta_las_columnas(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            tsv_vacio(raiz)
            al.actualizar_participants_tsv(raiz, [
                {"bids": "sub-002", "orden": "quest_tablet", "awareness": "aware", "edad": "9"},
                {"bids": "sub-001", "orden": "tablet_quest", "awareness": "unaware", "edad": ""},
            ])
            columnas, filas = al.leer_tsv(raiz / al.PARTICIPANTS_TSV)
            self.assertEqual(columnas, COLUMNAS)
            self.assertEqual([f["participant_id"] for f in filas], ["sub-001", "sub-002"])
            self.assertEqual(filas[0]["order"], "tablet_quest")
            self.assertEqual(filas[1]["awareness"], "aware")
            self.assertEqual(filas[1]["age"], "9")
            self.assertEqual(filas[0]["age"], al.NA)
            self.assertEqual(filas[0]["sex"], al.NA)

    def test_no_pisa_lo_que_ya_estaba(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            ruta = raiz / al.PARTICIPANTS_TSV
            ruta.write_text("\t".join(COLUMNAS) + "\nsub-001\t8\tF\tR\tn/a\tn/a\n", encoding="utf-8")
            al.actualizar_participants_tsv(raiz, [{"bids": "sub-001", "orden": "quest_tablet",
                                                   "awareness": "aware", "edad": "9"}])
            _, filas = al.leer_tsv(ruta)
            self.assertEqual(filas[0]["sex"], "F")
            self.assertEqual(filas[0]["age"], "8")  # la edad que ya estaba no se toca
            self.assertEqual(filas[0]["order"], "quest_tablet")

    def test_sin_conjunto_bids_no_escribe_nada(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(al.actualizar_participants_tsv(Path(d), [{"bids": "sub-001"}]))


class Dimensiones(unittest.TestCase):
    def test_limpia_y_descarta_las_vacias(self):
        dims = al.normalizar_dimensiones([
            {"nombre": " Diversión ", "pregunta": "¿?", "etiquetaInferior": "a", "etiquetaSuperior": "b"},
            {"nombre": "", "pregunta": "", "etiquetaInferior": "", "etiquetaSuperior": ""},
        ])
        self.assertEqual(len(dims), 1)
        self.assertEqual(dims[0]["nombre"], "Diversión")

    def test_a_medio_llenar_o_repetida(self):
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_dimensiones([{"nombre": "Diversión"}])
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_dimensiones([
                {"nombre": "D", "pregunta": "¿?", "etiquetaInferior": "a", "etiquetaSuperior": "b"},
                {"nombre": "d", "pregunta": "¿?", "etiquetaInferior": "a", "etiquetaSuperior": "b"},
            ])
        with self.assertRaises(al.ErrorDatos):
            al.normalizar_dimensiones("Diversión")


class Ajustes(unittest.TestCase):
    def test_labrecorder_trae_una_ruta_por_omision(self):
        """Viene puesta la del PC de la captura, pero se puede cambiar en Ajustes."""
        self.assertTrue(al.AJUSTES_POR_DEFECTO["labrecorder_cli"].endswith("LabRecorderCLI.exe"))
        with tempfile.TemporaryDirectory() as d:
            a = al.Almacen(Path(d) / "datos")
            self.assertEqual(a.ajustes()["labrecorder_cli"], al.AJUSTES_POR_DEFECTO["labrecorder_cli"])
            a.guardar_ajustes({"labrecorder_cli": "D:\\otro\\LabRecorderCLI.exe"})
            self.assertEqual(a.ajustes()["labrecorder_cli"], "D:\\otro\\LabRecorderCLI.exe")

    def test_les_quita_las_comillas_a_las_rutas(self):
        # «Copiar como ruta de acceso» del Explorador de Windows pega la ruta entre comillas.
        self.assertEqual(al.limpiar_ruta('"C:\\x\\y.exe" '), "C:\\x\\y.exe")
        self.assertEqual(al.limpiar_ruta("'C:/x'"), "C:/x")
        self.assertEqual(al.limpiar_ruta('C:/x"y'), 'C:/x"y')
        with tempfile.TemporaryDirectory() as d:
            a = al.Almacen(Path(d) / "datos")
            a.guardar_ajustes({"labrecorder_cli": '"C:\\x\\LabRecorderCLI.exe"'})
            self.assertEqual(a.ajustes()["labrecorder_cli"], "C:\\x\\LabRecorderCLI.exe")
        # Y una ruta ya guardada con comillas por una versión anterior también se lee limpia.
        with tempfile.TemporaryDirectory() as d:
            carpeta = Path(d) / "datos"
            carpeta.mkdir()
            (carpeta / "ajustes.json").write_text(
                '{"labrecorder_cli": "\\"C:/x/LabRecorderCLI.exe\\""}', encoding="utf-8")
            self.assertEqual(al.Almacen(carpeta).ajustes()["labrecorder_cli"], "C:/x/LabRecorderCLI.exe")


class AlmacenEnDisco(unittest.TestCase):
    def test_guarda_y_vuelve_a_leer(self):
        with tempfile.TemporaryDirectory() as d:
            raiz = Path(d)
            (raiz / "sourcedata").mkdir()
            tsv_vacio(raiz)
            a = al.Almacen(raiz / "datos")

            # Ajustes: solo se guardan las claves conocidas.
            a.guardar_ajustes({"study_root": str(raiz / "sourcedata"), "inventada": "x"})
            self.assertEqual(a.ajustes()["study_root"], str(raiz / "sourcedata"))
            self.assertNotIn("inventada", a.ajustes())
            self.assertEqual(a.sourcedata(), raiz / "sourcedata")
            self.assertEqual(a.raiz_bids(), raiz)

            # Participantes: se guardan y aparecen en participants.tsv.
            a.guardar_participante({"codigo": "P01", "orden": "quest_tablet"})
            a.guardar_participante({"codigo": "P02"})
            self.assertEqual([p["bids"] for p in a.participantes()], ["sub-001", "sub-002"])
            _, filas = al.leer_tsv(raiz / al.PARTICIPANTS_TSV)
            self.assertEqual(len(filas), 2)

            # Dimensiones: por omisión, las cuatro de siempre.
            self.assertEqual(len(a.dimensiones()), 4)
            a.guardar_dimensiones([{"nombre": "Solo una", "pregunta": "¿?", "etiquetaInferior": "a",
                                    "etiquetaSuperior": "b"}])
            self.assertEqual(len(a.dimensiones()), 1)

    def test_archivo_danado_no_rompe_nada(self):
        with tempfile.TemporaryDirectory() as d:
            a = al.Almacen(Path(d))
            a.ruta_participantes.write_text("{ esto no es json", encoding="utf-8")
            a.ruta_dimensiones.write_text("[1, 2, 3]", encoding="utf-8")
            self.assertEqual(a.participantes(), [])
            self.assertEqual(len(a.dimensiones()), 4)

    def test_study_root_que_no_termina_en_sourcedata(self):
        with tempfile.TemporaryDirectory() as d:
            a = al.Almacen(Path(d) / "datos")
            a.guardar_ajustes({"study_root": d})
            self.assertEqual(a.sourcedata(), Path(d) / "sourcedata")
            self.assertEqual(a.raiz_bids(), Path(d))

    def test_sin_study_root(self):
        with tempfile.TemporaryDirectory() as d:
            a = al.Almacen(Path(d) / "datos")
            self.assertIsNone(a.sourcedata())
            self.assertIsNone(a.raiz_bids())


if __name__ == "__main__":
    unittest.main()
