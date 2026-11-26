// Pantalla de inicio de TET (SPEC-tet §7): el investigador carga el archivo de configuración que
// preparó `tet-lab`, revisa el resumen y comienza la sesión. Debajo, la tabla de sesiones
// guardadas en el dispositivo.
//
// Sin archivo se puede comenzar una sesión de ejemplo (SPEC-tet §6), para probar la tablet.
import type { MountScreen } from '../main';
import { enterSessionMode, exitSessionMode } from '../../core/device';
import { formatTime } from '../../core/time';
import {
  dimensionOrder,
  DURACIONES_EJEMPLO,
  parseConfigText,
  sesionEjemplo,
  validateConfig,
} from '../config';
import { APP_VERSION, setPlan, type Config } from '../state';
import { mountSavedSessions } from './savedSessions';

/** Número con coma decimal para mostrar en la interfaz. */
function num(x: number, decimals: number): string {
  return x.toFixed(decimals).replace('.', ',');
}

/** «20 min (20:00)» o «1 h 0 min (60:00)», para el resumen de la duración. */
function duracionTexto(s: number): string {
  const min = s / 60;
  if (min < 60) return `${num(min, min % 1 ? 1 : 0)} min (${formatTime(s)})`;
  const h = Math.floor(min / 60);
  return `${h} h ${num(min - h * 60, 0)} min (${formatTime(s)})`;
}

/** Ejemplo del archivo que escribe `tet-lab`, para la ayuda de la pantalla. */
const EJEMPLO_ARCHIVO = `{
  "version": 1,
  "app": "tet",
  "participante": "P01",
  "condicion": "RM",
  "sesion": {
    "id": "sub-001_ses-001_run-001",
    "inicio_lsl_s": 1532.400,
    "fin_lsl_s": 2732.400,
    "duracion_s": 1200.0,
    "inicio_local": "2026-11-24T15:04:46.123-05:00"
  },
  "marcadores": [
    { "t": 0.0, "etiqueta": "Empezaste a jugar", "icono": "\u{1F6A9}" },
    { "t": 420.5, "etiqueta": "Nivel 2", "icono": "\u{1F6A9}" }
  ],
  "dimensiones": [
    { "nombre": "Diversión", "pregunta": "¿Cuánto te estabas divirtiendo?",
      "etiquetaInferior": "Nada", "etiquetaSuperior": "Muchísimo" }
  ],
  "orden_aleatorio": true,
  "practica": true,
  "resolucion_s": 5
}`;

export const mountSetup: MountScreen = (root, go) => {
  // La pantalla del investigador no va en pantalla completa ni con la orientación bloqueada.
  exitSessionMode();

  /** Nombre del archivo de configuración cargado; null si se usará la sesión de ejemplo. */
  let archivo: string | null = null;
  /** Configuración de la sesión que se va a comenzar. */
  let cfg: Config = sesionEjemplo();

  const el = document.createElement('section');
  el.className = 'researcher';
  el.innerHTML = `
    <h1>Trazado de experiencia de la sesión (TET)</h1>
    <p class="lead">Versión ${APP_VERSION} · <span id="offline-status">Comprobando el modo sin conexión…</span></p>

    <form id="setup-form" novalidate>
      <div class="card">
        <h2>Archivo de configuración</h2>
        <p class="muted hint">
          Lo prepara <code>tet-lab</code> en el computador de la captura: participante, duración de la
          sesión, marcadores del eje, dimensiones y el paso al tiempo de LSL.
        </p>
        <div class="row">
          <label class="btn file-btn">Elegir archivo de configuración
            <input type="file" id="f-config" accept=".json,application/json" hidden>
          </label>
          <button type="button" class="btn ghost" id="f-config-quitar" hidden>Quitar el archivo</button>
        </div>
        <p class="status" id="f-config-estado">Sin archivo: se comenzará con la sesión de ejemplo.</p>
        <ul class="errors" id="f-config-errores" hidden></ul>
        <details class="sample">
          <summary>Cómo es el archivo</summary>
          <pre id="f-config-ejemplo"></pre>
        </details>
      </div>

      <div class="card" id="card-ejemplo">
        <h2>Sesión de ejemplo</h2>
        <p class="muted hint">
          Sirve para probar la tablet: marcadores inventados, las 4 dimensiones de siempre y sin tiempo
          de LSL. El archivo JSON de salida queda marcado con <code>"ejemplo": true</code>.
        </p>
        <div class="fields">
          <div class="field">
            <label for="f-participante">Código del participante</label>
            <input type="text" id="f-participante" autocomplete="off" spellcheck="false">
            <small>Va en el nombre de los archivos y dentro de los CSV.</small>
          </div>
          <div class="field">
            <label for="f-duracion">Duración de la sesión</label>
            <select id="f-duracion"></select>
            <small>La escala del eje se adapta sola a la duración.</small>
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Antes de empezar</h2>
        <dl class="meta" id="resumen"></dl>
        <div class="fields checks">
          <label class="check"><input type="checkbox" id="f-practica"> Hacer la práctica del gatito</label>
        </div>
      </div>

      <div class="start-bar">
        <button type="submit" class="btn primary" id="comenzar">Comenzar sesión</button>
        <ul class="errors" id="errores" aria-live="assertive" hidden></ul>
      </div>
    </form>

    <div class="card" id="sesiones"></div>
  `;
  root.append(el);

  const $ = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
  const form = $<HTMLFormElement>('setup-form');
  const fConfig = $<HTMLInputElement>('f-config');
  const fConfigQuitar = $<HTMLButtonElement>('f-config-quitar');
  const fConfigEstado = $('f-config-estado');
  const fConfigErrores = $<HTMLUListElement>('f-config-errores');
  const cardEjemplo = $('card-ejemplo');
  const fParticipante = $<HTMLInputElement>('f-participante');
  const fDuracion = $<HTMLSelectElement>('f-duracion');
  const fPractica = $<HTMLInputElement>('f-practica');
  const resumen = $('resumen');
  const errores = $<HTMLUListElement>('errores');

  $('f-config-ejemplo').textContent = EJEMPLO_ARCHIVO;
  for (const s of DURACIONES_EJEMPLO) {
    const o = document.createElement('option');
    o.value = String(s);
    o.textContent = duracionTexto(s);
    fDuracion.append(o);
  }
  fParticipante.value = cfg.participante;
  fDuracion.value = String(cfg.duracionS);
  fPractica.checked = cfg.practica;

  const listaErrores = (ul: HTMLUListElement, mensajes: readonly string[]) => {
    ul.replaceChildren(
      ...mensajes.map((m) => {
        const li = document.createElement('li');
        li.textContent = m;
        return li;
      }),
    );
    ul.hidden = mensajes.length === 0;
  };

  // ------------------------------------------------------------------------
  // Resumen de la sesión (SPEC-tet §7)
  // ------------------------------------------------------------------------
  function lineas(): [string, string][] {
    const lsl = cfg.sincronizacion.lslS;
    const inicio = cfg.inicioLocal === null ? null : new Date(cfg.inicioLocal);
    return [
      ['Configuración', archivo === null ? 'Sesión de ejemplo (sin archivo)' : `Archivo «${archivo}»`],
      ['Participante', cfg.participante.trim() === '' ? '(falta)' : cfg.participante],
      ['Condición', cfg.condicion === 'RM' ? 'Realidad mixta (RM)' : 'Tablet'],
      ['Sesión', cfg.sesionId ?? '(sin nombre de sesión)'],
      ...(inicio && !Number.isNaN(inicio.getTime())
        ? ([['Jugó el', inicio.toLocaleString('es-CO')]] as [string, string][])
        : []),
      ['Duración', duracionTexto(cfg.duracionS)],
      ['Marcadores en el eje', String(cfg.marcadores.length)],
      [
        `Dimensiones (${cfg.dimensiones.length})`,
        cfg.dimensiones.map((d) => d.nombre).join(' · ') || '(ninguna)',
      ],
      ['Orden', cfg.ordenAleatorio ? 'Aleatorio: se sortea al comenzar' : 'El del archivo'],
      ['Práctica', cfg.practica ? 'Sí, la historieta del gatito (10 min)' : 'No'],
      ['Tiempo de LSL', lsl === null ? 'No: la columna tiempo_lsl_s queda vacía' : `Sí, desde ${num(lsl, 3)} s`],
      ['Resolución de exportación', `${num(cfg.resolucionS, cfg.resolucionS % 1 ? 1 : 0)} s`],
    ];
  }

  function render() {
    cardEjemplo.hidden = archivo !== null;
    fConfigQuitar.hidden = archivo === null;
    fPractica.checked = cfg.practica;
    resumen.replaceChildren();
    for (const [k, v] of lineas()) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      resumen.append(dt, dd);
    }
  }

  // ------------------------------------------------------------------------
  // Sesión de ejemplo: lo único que se escribe en la tablet
  // ------------------------------------------------------------------------
  function usarEjemplo() {
    archivo = null;
    cfg = sesionEjemplo(Number(fDuracion.value), fParticipante.value);
    cfg.practica = fPractica.checked;
    render();
  }

  fParticipante.addEventListener('input', usarEjemplo);
  fDuracion.addEventListener('change', usarEjemplo);
  fPractica.addEventListener('change', () => {
    cfg = { ...cfg, practica: fPractica.checked };
    render();
  });

  // ------------------------------------------------------------------------
  // Lectura del archivo de configuración (SPEC-tet §6)
  // ------------------------------------------------------------------------
  fConfig.addEventListener('change', () => {
    const f = fConfig.files?.[0];
    if (!f) return;
    fConfigEstado.textContent = `Leyendo «${f.name}»…`;
    fConfigEstado.className = 'status';
    listaErrores(fConfigErrores, []);
    void f
      .text()
      .then((texto) => {
        const v = parseConfigText(texto);
        if (!v.ok) {
          // Un archivo que no sirve no reemplaza al que ya estaba cargado.
          fConfigEstado.textContent = `«${f.name}» no se puede usar:`;
          fConfigEstado.className = 'status error';
          listaErrores(fConfigErrores, v.errors);
          return;
        }
        archivo = f.name;
        cfg = v.config;
        errores.hidden = true;
        fConfigEstado.textContent = `«${f.name}» cargado.`;
        fConfigEstado.className = 'status ok';
        render();
      })
      .catch(() => {
        fConfigEstado.textContent = `No se pudo leer «${f.name}».`;
        fConfigEstado.className = 'status error';
      });
  });

  fConfigQuitar.addEventListener('click', () => {
    fConfig.value = '';
    listaErrores(fConfigErrores, []);
    fConfigEstado.textContent = 'Sin archivo: se comenzará con la sesión de ejemplo.';
    fConfigEstado.className = 'status';
    usarEjemplo();
  });

  // ------------------------------------------------------------------------
  // Comenzar
  // ------------------------------------------------------------------------
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = validateConfig(cfg);
    if (!v.ok) {
      listaErrores(errores, v.errors);
      return;
    }
    errores.hidden = true;
    setPlan({ config: v.config, orden: dimensionOrder(v.config) });
    // Pantalla completa y horizontal desde el gesto del botón (SPEC-tet §8.7).
    void enterSessionMode();
    go('tracing');
  });

  // ------------------------------------------------------------------------
  // Estado sin conexión
  // ------------------------------------------------------------------------
  const offline = $('offline-status');
  if (!('serviceWorker' in navigator)) {
    offline.textContent = 'este navegador no admite service workers: no funcionará sin conexión.';
    offline.className = 'warn-text';
  } else {
    void navigator.serviceWorker.ready.then(() => {
      offline.textContent = 'lista para usarse sin conexión.';
      offline.className = 'ok-text';
    });
  }

  render();
  const unmountSessions = mountSavedSessions($('sesiones'));

  return () => {
    unmountSessions();
  };
};
