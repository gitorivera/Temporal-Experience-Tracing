"""Pruebas del enrutado de servidor.py, sin abrir ningún puerto.

Uso (dentro de tet-lab/):  python -m unittest discover -s . -p "test_*.py"
"""
import json
import tempfile
import time
import unittest
from pathlib import Path

import almacen as al
import lsl
import servidor as sv

DIM = {"nombre": "Diversión", "pregunta": "¿?", "etiquetaInferior": "Nada", "etiquetaSuperior": "Mucho"}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.raiz = Path(self.tmp.name)
        (self.raiz / "sourcedata").mkdir()
        (self.raiz / al.PARTICIPANTS_TSV).write_text(
            "participant_id\tage\tsex\thandedness\torder\tawareness\n", encoding="utf-8")
        self.al = al.Almacen(self.raiz / "datos")
        self.al.guardar_ajustes({"study_root": str(self.raiz / "sourcedata")})

    def tearDown(self):
        self.tmp.cleanup()

    def pedir(self, ruta, cuerpo=None):
        return sv.procesar(ruta, cuerpo or {}, self.al)

    def captura_lista(self):
        self.pedir("/api/participante", {"participante": {"codigo": "P01"}})
        return self.pedir("/api/captura/crear", {
            "participante": "P01", "sub": "sub-001", "ses": 1, "run": 1,
            "acq": "quest", "modalidad": "eeg", "dimensiones": [DIM],
        })

    def escribir_ndjson(self, carpeta, eventos, nombre="events_P01_20261126.ndjson"):
        """Un NDJSON como el que deja el juego: una línea JSON por evento."""
        ruta = Path(carpeta) / nombre
        lineas = [json.dumps({"lsl": t, "evento": e}, ensure_ascii=False) for t, e in eventos]
        ruta.write_text("".join(linea + "\n" for linea in lineas), encoding="utf-8")
        return ruta


class Elegir(Base):
    """«Buscar…» abre `dialogo.py` en otro proceso; aquí se finge esa llamada."""

    def setUp(self):
        super().setUp()
        self.ordenes = []
        self.real = sv.subprocess.run

        class Resultado:
            returncode = 0
            stdout = "C:\\elegida\\LabRecorderCLI.exe\n"
            stderr = ""

        def correr(orden, **kw):
            self.ordenes.append(orden)
            return Resultado()

        sv.subprocess.run = correr

    def tearDown(self):
        sv.subprocess.run = self.real
        super().tearDown()

    def test_archivo_con_filtro_y_carpeta_de_partida(self):
        r = self.pedir("/api/elegir", {
            "que": "archivo", "titulo": "LabRecorderCLI.exe", "filtro": "Programas|*.exe",
            "desde": "C:\\vieja\\LabRecorderCLI.exe",
        })
        self.assertEqual(r["ruta"], "C:\\elegida\\LabRecorderCLI.exe")
        orden = self.ordenes[-1]
        self.assertEqual(orden[2], "archivo")
        self.assertIn("dialogo.py", orden[1])
        # De un archivo se abre su carpeta, no el archivo.
        self.assertEqual(orden[orden.index("--desde") + 1], "C:\\vieja")
        self.assertEqual(orden[orden.index("--filtro") + 1], "Programas|*.exe")

    def test_carpeta(self):
        self.pedir("/api/elegir", {"que": "carpeta", "titulo": "sourcedata", "desde": "C:\\datos"})
        orden = self.ordenes[-1]
        self.assertEqual(orden[2], "carpeta")
        self.assertEqual(orden[orden.index("--desde") + 1], "C:\\datos")
        self.assertNotIn("--filtro", orden)

    def test_si_falla_el_dialogo_lo_dice(self):
        class Malo:
            returncode = 1
            stdout = ""
            stderr = "ModuleNotFoundError: No module named 'tkinter'\n"

        sv.subprocess.run = lambda orden, **kw: Malo()
        with self.assertRaises(sv.ErrorApi) as e:
            self.pedir("/api/elegir", {"que": "archivo"})
        self.assertIn("tkinter", str(e.exception))


class DetectarTablet(Base):
    """El botón «Detectar» de Ajustes, con un ADB de mentira."""

    def setUp(self):
        super().setUp()
        self.real_buscar = sv.qv.buscar_adb
        self.real_runner = sv.qv.runner_real
        sv.qv.buscar_adb = lambda: "adb.exe"
        self.salidas = {}

        def runner(adb, serial=None):
            def run(args):
                if args[0] == "devices":
                    return 0, self.salidas.get("devices", "List of devices attached\n")
                if args[0] == "shell" and "df" in args[1]:
                    # `df -h /sdcard | tail -1`: una sola línea, la que lee `Aparato.libre`.
                    return 0, "/dev/fuse 49G 22G 27G 45% /storage/emulated\n"
                return 0, self.salidas.get("shell", "")
            return run

        sv.qv.runner_real = runner

    def tearDown(self):
        sv.qv.buscar_adb = self.real_buscar
        sv.qv.runner_real = self.real_runner
        super().tearDown()

    def test_una_tablet_autorizada(self):
        self.salidas["devices"] = ("List of devices attached\n"
                                   "R52T905R69N            device product:x model:SM_P613 transport_id:1\n")
        self.salidas["shell"] = "/sdcard/Android/data/com.UTP.ColorQuestTablet\n"
        r = self.pedir("/api/tablet/detectar", {})
        self.assertTrue(r["ok"])
        self.assertEqual(r["serie"], "R52T905R69N")
        self.assertIn("SM P613", r["detalle"])
        self.assertIn("27G libres de 49G", r["detalle"])
        self.assertIn("ColorQuest instalado", r["detalle"])

    def test_sin_autorizar_dice_que_hacer(self):
        self.salidas["devices"] = "List of devices attached\nR52T905R69N            unauthorized\n"
        r = self.pedir("/api/tablet/detectar", {})
        self.assertNotIn("ok", r)
        self.assertEqual(r["serie"], "R52T905R69N")
        self.assertIn("autoriz", r["problema"])
        self.assertIn("depuración USB", r["problema"])

    def test_sin_ninguna_conectada(self):
        self.salidas["devices"] = "List of devices attached\n"
        r = self.pedir("/api/tablet/detectar", {})
        self.assertEqual(r["aparatos"], [])
        self.assertIn("No hay ninguna tablet conectada", r["problema"])

    def test_varias_pide_elegir_y_luego_vale_la_serie(self):
        self.salidas["devices"] = ("List of devices attached\n"
                                   "AAA  device model:SM_P613\n"
                                   "BBB  device model:Quest_3\n")
        r = self.pedir("/api/tablet/detectar", {})
        self.assertEqual(len(r["aparatos"]), 2)
        self.assertIn("elige", r["problema"])
        # Con la serie dicha, ya no hay duda.
        r = self.pedir("/api/tablet/detectar", {"serie": "AAA"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["serie"], "AAA")

    def test_sin_adb(self):
        def no_hay():
            raise sv.qv.ErrorAparato("No se encontró adb. Instala Android platform-tools…")

        sv.qv.buscar_adb = no_hay
        r = self.pedir("/api/tablet/detectar", {})
        self.assertIn("adb", r["problema"])


class Datos(Base):
    def test_datos_iniciales(self):
        # La ruta por omisión apunta al PC de la captura; aquí se vacía para no depender de él.
        self.pedir("/api/ajustes", {"ajustes": {"labrecorder_cli": ""}})
        d = self.pedir("/api/datos")
        self.assertEqual(d["participantes"], [])
        self.assertEqual(len(d["dimensiones"]), 4)
        self.assertEqual(d["capturas"], [])
        self.assertFalse(d["grabacion"]["hay"])
        self.assertTrue(any("LabRecorderCLI" in a for a in d["avisos"]))

    def test_ruta_que_no_existe(self):
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/inventada")

    def test_guardar_ajustes_y_participante(self):
        falso = self.raiz / "LabRecorderCLI.exe"
        falso.write_text("", encoding="utf-8")
        d = self.pedir("/api/ajustes", {"ajustes": {"labrecorder_cli": str(falso)}})
        self.assertEqual(d["ajustes"]["labrecorder_cli"], str(falso))
        self.assertFalse(any("LabRecorderCLI" in a for a in d["avisos"]))
        # Si la ruta no existe, se avisa.
        d = self.pedir("/api/ajustes", {"ajustes": {"labrecorder_cli": "C:/no/esta/LabRecorderCLI.exe"}})
        self.assertTrue(any("No está LabRecorderCLI" in a for a in d["avisos"]))

        d = self.pedir("/api/participante", {"participante": {"codigo": "P01"}})
        self.assertEqual(d["participante"]["bids"], "sub-001")
        _, filas = al.leer_tsv(self.raiz / al.PARTICIPANTS_TSV)
        self.assertEqual(filas[0]["participant_id"], "sub-001")

    def test_participante_repetido(self):
        self.pedir("/api/participante", {"participante": {"codigo": "P01"}})
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/participante", {"participante": {"codigo": "P01"}})

    def test_dimensiones(self):
        d = self.pedir("/api/dimensiones", {"dimensiones": [DIM]})
        self.assertEqual(len(d["dimensiones"]), 1)
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/dimensiones", {"dimensiones": [{"nombre": "Sola"}]})


class Capturas(Base):
    def test_vista_previa(self):
        v = self.pedir("/api/captura/vista", {
            "participante": "P01", "sub": "sub-001", "ses": 1, "run": 1,
            "acq": "quest", "modalidad": "eeg", "dimensiones": [DIM],
        })
        self.assertEqual(v["archivo"], "sub-001_ses-001_task-colorquest_acq-quest_run-001_eeg.xdf")
        self.assertEqual(v["errores"], [])
        self.assertEqual(v["run_libre"], 1)

    def test_crear_y_listar(self):
        c = self.captura_lista()
        self.assertTrue(Path(c["carpeta"]).is_dir())
        d = self.pedir("/api/datos")
        self.assertEqual(len(d["capturas"]), 1)
        self.assertEqual(d["capturas"][0]["participante"], "P01")

    def test_crear_sin_dimensiones(self):
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/crear", {"participante": "P01", "sub": "sub-001", "ses": 1,
                                              "run": 1, "acq": "quest", "modalidad": "eeg", "dimensiones": []})


class ArchivoDeTet(Base):
    def test_escribe_el_archivo_de_la_tablet(self):
        c = self.captura_lista()
        r = self.pedir("/api/captura/config", {
            "carpeta": c["carpeta"],
            "inicio_lsl_s": 1532.4,
            "fin_lsl_s": 2732.4,
            "marcadores": [{"t": 10, "etiqueta": "Nivel 2", "icono": "🚩"}],
        })
        self.assertEqual(r["errores"], [])
        ruta = Path(r["ruta"])
        self.assertTrue(ruta.is_file())
        datos = json.loads(ruta.read_text(encoding="utf-8"))
        self.assertEqual(datos["app"], "tet")
        self.assertEqual(datos["participante"], "P01")
        self.assertAlmostEqual(datos["sesion"]["duracion_s"], 1200.0)
        self.assertEqual(datos["marcadores"][0]["etiqueta"], "Nivel 2")
        # Los tiempos de LSL quedan en la captura, para no tener que volver a escribirlos.
        guardada = self.pedir("/api/datos")["capturas"][0]
        self.assertAlmostEqual(guardada["inicio_lsl_s"], 1532.4)
        self.assertTrue(any(p["paso"] == "config" for p in guardada["bitacora"]))

    def test_sin_duracion_no_escribe(self):
        c = self.captura_lista()
        r = self.pedir("/api/captura/config", {"carpeta": c["carpeta"], "marcadores": []})
        self.assertEqual(r["ruta"], "")
        self.assertTrue(any("duración" in e for e in r["errores"]))

    def test_carpeta_fuera_del_study_root(self):
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/config", {"carpeta": str(self.raiz.parent), "duracion_s": 600})

    def test_carpeta_sin_captura(self):
        suelta = self.raiz / "sourcedata" / "sub-009"
        suelta.mkdir(parents=True)
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/config", {"carpeta": str(suelta), "duracion_s": 600})

    def test_tablet_fuera_del_study_root(self):
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/tablet", {"ruta": str(self.raiz / "otro.json")})


class GrabacionFalsa:
    """Lo que el servidor le pide a lsl.Grabacion, sin LabRecorderCLI."""

    creadas: list = []

    def __init__(self, exe, archivo, consultas, **kw):
        self.exe, self.archivo, self.consultas = exe, Path(archivo), consultas
        self.inicio_lsl_s = None
        self.fin_lsl_s = None
        self.viva = False
        GrabacionFalsa.creadas.append(self)

    def empezar(self):
        self.inicio_lsl_s = 1000.0
        self.viva = True

    def parar(self, espera=None):
        self.fin_lsl_s = 1300.0
        self.viva = False

    def estado(self):
        return {"viva": self.viva, "archivo": str(self.archivo), "inicio_lsl_s": self.inicio_lsl_s,
                "fin_lsl_s": self.fin_lsl_s, "duracion_s": None, "tamano": 0, "codigo": None, "lineas": []}


class Grabar(Base):
    def setUp(self):
        super().setUp()
        GrabacionFalsa.creadas = []
        self.real = lsl.Grabacion
        sv.GRABACION = None
        sv.GRABACION_CARPETA = None

    def tearDown(self):
        lsl.Grabacion = self.real
        sv.GRABACION = None
        sv.GRABACION_CARPETA = None
        super().tearDown()

    def test_sin_labrecorder_no_se_graba(self):
        self.pedir("/api/ajustes", {"ajustes": {"labrecorder_cli": ""}})
        c = self.captura_lista()
        with self.assertRaises(sv.ErrorApi) as e:
            self.pedir("/api/captura/grabar", {"carpeta": c["carpeta"]})
        self.assertIn("Falta la ruta", str(e.exception))

    def test_empezar_y_parar_guardan_los_tiempos(self):
        lsl.Grabacion = GrabacionFalsa
        c = self.captura_lista()
        r = self.pedir("/api/captura/grabar", {"carpeta": c["carpeta"]})
        self.assertTrue(r["hay"])
        self.assertTrue(r["viva"])
        # Con gorro se piden los dos streams: el del juego y el de EEG (SPEC-tet-lab §6).
        self.assertEqual(len(GrabacionFalsa.creadas[0].consultas), 2)
        guardada = self.pedir("/api/datos")["capturas"][0]
        self.assertEqual(guardada["inicio_lsl_s"], 1000.0)

        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/grabar", {"carpeta": c["carpeta"]})

        r = self.pedir("/api/captura/parar", {})
        self.assertFalse(r["viva"])
        guardada = self.pedir("/api/datos")["capturas"][0]
        self.assertEqual(guardada["fin_lsl_s"], 1300.0)
        self.assertTrue(any(p["paso"] == "grabacion" for p in guardada["bitacora"]))

    def test_parar_sin_grabacion(self):
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/parar", {})

    def test_streams_responde_aunque_no_haya_nada(self):
        r = self.pedir("/api/lsl/streams", {"modalidad": "beh", "espera": 0.05})
        self.assertIn("streams", r)
        self.assertIn("esperados", r)


class Marcadores(Base):
    def test_sin_xdf_ni_ndjson(self):
        c = self.captura_lista()
        r = self.pedir("/api/captura/marcadores", {"carpeta": c["carpeta"], "inicio_lsl_s": 1000, "duracion_s": 60})
        self.assertEqual(r["marcadores"], [])
        self.assertTrue(any("No hay XDF ni NDJSON" in a for a in r["avisos"]))

    def test_con_ndjson_del_juego(self):
        c = self.captura_lista()
        self.escribir_ndjson(c["carpeta"], [(1010.0, "inicio partida"), (1020.0, "acierto objetivo 3"),
                                            (1021.0, "premio puntos 10")])
        r = self.pedir("/api/captura/marcadores", {"carpeta": c["carpeta"], "inicio_lsl_s": 1000, "duracion_s": 60})
        # El premio va un segundo después del combo: no se juntan (el mínimo es 1 s justo).
        self.assertEqual([m["t"] for m in r["marcadores"]], [10.0, 20.0, 21.0])
        self.assertEqual([m["etiqueta"] for m in r["marcadores"]],
                         ["Empezaste a jugar", "Tres seguidas", "Premio"])
        self.assertEqual(r["tramo"], {"desde": 10.0, "hasta": 21.0})

    def test_maximo(self):
        c = self.captura_lista()
        self.escribir_ndjson(c["carpeta"], [(1000.0 + i * 5, "premio") for i in range(10)])
        r = self.pedir("/api/captura/marcadores",
                       {"carpeta": c["carpeta"], "inicio_lsl_s": 1000, "duracion_s": 60, "maximo": 3})
        self.assertEqual(len(r["marcadores"]), 3)


class Pasos(Base):
    def test_paso_que_no_existe(self):
        c = self.captura_lista()
        with self.assertRaises(sv.ErrorApi):
            self.pedir("/api/captura/tarea", {"carpeta": c["carpeta"], "tipo": "inventado"})

    def test_integridad_deja_su_informe(self):
        c = self.captura_lista()
        r = self.pedir("/api/captura/tarea", {"carpeta": c["carpeta"], "tipo": "integridad"})
        tarea = sv.TAREAS.ver(r["id"])
        limite = time.time() + 20
        while tarea.viva and time.time() < limite:
            time.sleep(0.02)
        self.assertFalse(tarea.viva, "la tarea no terminó")
        self.assertIsNone(tarea.error)
        self.assertTrue((Path(c["carpeta"]) / "integridad.txt").is_file())
        guardada = self.pedir("/api/datos")["capturas"][0]
        self.assertTrue(any(p["paso"] == "integridad" for p in guardada["bitacora"]))


if __name__ == "__main__":
    unittest.main()
