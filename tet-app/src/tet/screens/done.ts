// Pantalla final de TET (SPEC-tet §11): mensaje para el niño y, plegada, la sección del
// investigador con el resumen, las curvas sobre el eje de la sesión y las descargas.
import type { MountScreen } from '../main';
import { fitCanvas, readPalette } from '../../core/canvas';
import {
  canShareFiles,
  downloadFile,
  SHARE_BUSY_MESSAGE,
  shareErrorMessage,
  shareableFiles,
  shareFiles,
} from '../../core/download';
import { buildAllFiles, fileBase, type OutputFile } from '../../core/export';
import { practiceSummary, summaryRows } from '../../core/summary';
import { pointsOf, syncModel, type Sync } from '../../core/sync';
import { formatTime } from '../../core/time';
import type { Marcador } from '../axis';
import { expectedAt, REFERENCIA_GATITO, VINETAS } from '../practice';
import { takeFinished, type DimensionRecord, type SessionData } from '../state';
import { drawMini } from '../trace/render';

const FILE_LABELS: Record<OutputFile['kind'], string> = {
  ventanas: 'CSV por ventanas',
  hz10: 'CSV a 10 Hz',
  toques: 'CSV de toques',
  json: 'JSON completo',
};

const num = (x: number, d: number) => x.toFixed(d).replace('.', ',');

/** Los marcadores del eje viajan en `eventos` (ver tet/session.ts). */
function marcadoresDe(s: SessionData): Marcador[] {
  return s.eventos.map((e) => ({ t: e.t, etiqueta: e.label, icono: e.icon }));
}

function duracionDe(s: SessionData): number {
  return s.ventana ? s.ventana.finS - s.ventana.inicioS : (s.dimensiones[0]?.duracionS ?? 0);
}

/** Cómo se pasa de los segundos de la sesión al reloj de LSL (SPEC-tet §10.2). */
function syncText(sync: Sync, duracionS: number): string {
  const modelo = syncModel(sync);
  if (modelo === 'sin_sync') return 'sin tiempo de LSL (la columna tiempo_lsl_s queda vacía)';
  const p = pointsOf(sync);
  if (modelo === 'un_punto') return `desfase: el segundo 0 de la sesión es ${num(sync.lslS!, 3)} s de LSL`;
  const primero = p[0]!;
  const ultimo = p[p.length - 1]!;
  const escala = (ultimo.lslS - primero.lslS) / (ultimo.videoS - primero.videoS);
  return (
    `0 s = ${num(primero.lslS, 3)} s de LSL y ${num(duracionS, 1)} s = ${num(ultimo.lslS, 3)} s de LSL` +
    ` · escala ${num(escala, 6)}`
  );
}

function metaLines(s: SessionData): [string, string][] {
  const duracion = duracionDe(s);
  return [
    ['Participante', s.participante],
    ['Condición', s.condicion === 'RM' ? 'Realidad mixta (RM)' : 'Tablet'],
    ['Duración de la sesión', `${formatTime(duracion)} (${num(duracion, 1)} s)`],
    ['Inicio del trazado', new Date(s.inicio).toLocaleString('es-CO')],
    ['Marcadores en el eje', String(s.eventos.length)],
    ['Orden de las dimensiones', s.ordenAleatorio ? 'Aleatorio' : 'El del archivo'],
    ['Tiempo de LSL', syncText(s.sincronizacion, duracion)],
    ['Resolución de exportación', `${num(s.resolucionS, s.resolucionS % 1 ? 1 : 0)} s`],
  ];
}

export const mountDone: MountScreen = (root, go) => {
  const finished = takeFinished();
  const s = finished?.session ?? null;
  const el = document.createElement('section');
  el.className = 'researcher done';
  el.innerHTML = `
    <div class="thanks"><p class="big">¡Terminaste! Gracias por dibujar tus líneas.</p></div>
    <details class="card done-panel" id="panel" hidden>
      <summary>Para el investigador</summary>
      <p class="status" id="guardado" aria-live="polite">Guardando la sesión en este dispositivo…</p>
      <p class="notice warn" id="aviso-antes" hidden></p>
      <p class="notice warn" id="aviso-ejemplo" hidden>
        Esta sesión fue la de ejemplo: los datos sirven solo para probar la aplicación.
      </p>
      <dl class="meta" id="meta"></dl>

      <h3>Resumen por dimensión</h3>
      <div class="tablewrap">
        <table>
          <thead><tr>
            <th>Orden</th><th>Dimensión</th><th>Cobertura</th><th>Tiempo de respuesta</th>
            <th>Trazos</th><th>Toques</th>
          </tr></thead>
          <tbody id="filas"></tbody>
        </table>
      </div>
      <p class="practice-note" id="nota-practica"></p>

      <h3>Curvas</h3>
      <div class="minis" id="minis"></div>

      <h3>Archivos</h3>
      <p class="muted" id="base"></p>
      <div class="row" id="descargas"></div>
      <p class="status" id="dl-status" aria-live="polite"></p>
    </details>
    <div class="row done-actions">
      <button type="button" class="btn" id="nueva">Nueva sesión</button>
    </div>
  `;
  root.append(el);

  const $ = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
  const btnNueva = $<HTMLButtonElement>('nueva');
  /**
   * La sesión está a salvo: quedó en IndexedDB o se descargó o compartió algo. Si no, «Nueva
   * sesión» pide confirmación.
   */
  let saved = true;
  let armed: ReturnType<typeof setTimeout> | null = null;
  const disarm = () => {
    if (armed !== null) clearTimeout(armed);
    armed = null;
    btnNueva.textContent = 'Nueva sesión';
    btnNueva.classList.remove('danger');
  };

  btnNueva.addEventListener('click', () => {
    if (s && !saved && armed === null) {
      btnNueva.textContent = 'La sesión no quedó guardada y no descargaste los archivos. Toca otra vez para salir';
      btnNueva.classList.add('danger');
      armed = setTimeout(disarm, 5000);
      return;
    }
    disarm();
    go('setup');
  });

  if (!s) return () => disarm();

  const panel = $<HTMLDetailsElement>('panel');
  panel.hidden = false;

  const guardado = $('guardado');
  let alive = true;
  const vacia = s.practica === null && s.dimensiones.length === 0;
  void finished!.guardado.then((ok) => {
    if (!alive) return;
    if (vacia) {
      // Se terminó antes de completar nada: no hay nada guardado ni que descargar con sentido.
      guardado.textContent = 'No se terminó ninguna dimensión: esta sesión no tiene datos.';
      guardado.className = 'status warn';
    } else if (ok) {
      guardado.textContent = 'Sesión guardada en este dispositivo. También aparece en la tabla de sesiones guardadas.';
      guardado.className = 'status ok';
    } else {
      saved = false;
      guardado.textContent = 'No se pudo guardar la sesión en este dispositivo. Descarga los archivos antes de salir.';
      guardado.className = 'status error';
      panel.open = true;
    }
  });
  $('aviso-ejemplo').hidden = s.ejemplo !== true;
  if (finished!.terminadaAntes) {
    const p = $('aviso-antes');
    p.textContent =
      `El investigador terminó la sesión antes de tiempo: ${s.dimensiones.length} de ` +
      `${finished!.totalDimensiones} dimensiones respondidas.`;
    p.hidden = false;
  }

  // Metadatos
  const meta = $('meta');
  for (const [k, v] of metaLines(s)) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    meta.append(dt, dd);
  }

  // Tabla: sin «saltos en el video» (no hay video) y las pasadas son los trazos.
  const tbody = $('filas');
  for (const r of summaryRows(s)) {
    const tr = document.createElement('tr');
    for (const c of [r.orden, r.nombre, r.cobertura, r.tiempo, r.pasadas, r.toques]) {
      const td = document.createElement('td');
      td.textContent = String(c);
      tr.append(td);
    }
    tbody.append(tr);
  }
  const nota = practiceSummary(s, REFERENCIA_GATITO);
  $('nota-practica').textContent =
    nota === null ? 'Esta sesión no tuvo práctica: no hay correlación que mostrar.' : `Práctica: ${nota}`;

  // Miniaturas: la curva sobre el eje de la sesión, con los marcadores debajo (SPEC-tet §11).
  const marcadores = marcadoresDe(s);
  const minis: { canvas: HTMLCanvasElement; rec: DimensionRecord; practica: boolean }[] = [];
  const all = [
    ...(s.practica ? [{ rec: s.practica, practica: true }] : []),
    ...s.dimensiones.map((rec) => ({ rec, practica: false })),
  ];
  for (const { rec, practica } of all) {
    const fig = document.createElement('figure');
    const cap = document.createElement('figcaption');
    cap.textContent = practica ? 'Práctica (punteada: la historia del gatito)' : rec.dimension.nombre;
    const dur = document.createElement('span');
    dur.className = 'muted';
    dur.textContent = ` · ${formatTime(rec.duracionS)}`;
    cap.append(dur);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `Curva de ${rec.dimension.nombre}`);
    fig.append(cap, canvas);
    $('minis').append(fig);
    minis.push({ canvas, rec, practica });
  }
  const drawMinis = () => {
    if (!panel.open) return;
    const palette = readPalette();
    for (const m of minis) {
      const c = fitCanvas(m.canvas);
      if (!c) continue;
      if (m.practica) drawMini(c.ctx, c.w, c.h, m.rec.valores, m.rec.duracionS, palette, VINETAS, expectedAt);
      else drawMini(c.ctx, c.w, c.h, m.rec.valores, m.rec.duracionS, palette, marcadores);
    }
  };
  // Con la sección plegada los canvas miden 0: se dibujan al abrirla.
  panel.addEventListener('toggle', () => requestAnimationFrame(drawMinis));
  const ro = new ResizeObserver(drawMinis);
  for (const m of minis) ro.observe(m.canvas);
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener('change', drawMinis);

  // Descargas: un botón por archivo (no hay «Descargar todos») y «Compartir» solo con los CSV.
  const files = buildAllFiles(s);
  $('base').textContent = `Nombre base: ${fileBase(s)}`;
  const status = $('dl-status');
  const box = $('descargas');
  for (const f of files) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = f.kind === 'ventanas' ? 'btn primary' : 'btn';
    b.textContent = FILE_LABELS[f.kind];
    b.title = f.name;
    b.addEventListener('click', () => {
      downloadFile(f);
      saved = true;
      disarm();
      status.textContent = `Descargado: ${f.name}`;
      status.className = 'status ok';
    });
    box.append(b);
  }
  const csvs = shareableFiles(files);
  if (canShareFiles(csvs)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sea';
    b.textContent = 'Compartir los 3 CSV';
    b.title = 'El JSON no se puede compartir desde el navegador: descárgalo con su botón.';
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        const r = await shareFiles(csvs, fileBase(s));
        if (r === 'compartido') {
          saved = true;
          disarm();
          status.textContent = 'CSV compartidos. El JSON se descarga con su botón.';
          status.className = 'status ok';
        } else if (r === 'ocupado') {
          status.textContent = SHARE_BUSY_MESSAGE;
          status.className = 'status warn';
        }
      } catch (err) {
        status.textContent = shareErrorMessage(err);
        status.className = 'status error';
      } finally {
        b.disabled = false;
      }
    });
    box.append(b);
  }

  return () => {
    alive = false;
    disarm();
    ro.disconnect();
    mql.removeEventListener('change', drawMinis);
  };
};
