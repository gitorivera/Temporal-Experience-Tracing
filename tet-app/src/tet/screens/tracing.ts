// Pantalla del niño en TET (SPEC-tet §8 y §9): el eje de la sesión completa, el trazo con el dedo
// de un tirón, «Deshacer», «Repetir» y «Listo», para la práctica y para cada dimensión.
//
// A diferencia de TET-Kid no hay video ni línea que avance sola: el tiempo lo pone la posición
// del dedo sobre el eje.
import type { MountScreen } from '../main';
import { fitCanvas, readPalette, timeFromX, valueFromY, xFromTime, type Palette } from '../../core/canvas';
import { ScreenAwake } from '../../core/device';
import { isoLocal } from '../../core/export';
import { deleteSession, putSession, sessionId, toStored } from '../../core/storage';
import { correlationLevel, interpretCorrelation } from '../../core/summary';
import type { Marcador } from '../axis';
import {
  expectedAt,
  practiceCorrelation,
  PRACTICE_DIMENSION,
  PRACTICE_DURATION,
  REFERENCIA_GATITO,
  VINETAS,
} from '../practice';
import { buildSession } from '../session';
import { setFinished, takePlan, type Dimension, type DimensionRecord, type SessionData } from '../state';
import { TraceRecorder } from '../trace/recorder';
import { AXIS_HEIGHT, drawAxis, drawMini, drawSession } from '../trace/render';

/** Distancia máxima, en píxeles, para que un toque en el eje cuente como toque a un marcador. */
const TOQUE_MARCADOR_PX = 28;

/** Cuánto se queda en pantalla el nombre del marcador que se tocó. */
const AVISO_MARCADOR_MS = 3000;

interface Item {
  dimension: Dimension;
  practica: boolean;
  duracionS: number;
  marcadores: readonly Marcador[];
}

const MSG = {
  vacia: 'Dibuja tu línea de principio a fin.',
  incompleta: 'Falta un pedazo de la línea.',
} as const;

function instruction(practica: boolean): string {
  return practica
    ? 'Esta es la historia de un gatito. Mira los dibujos de abajo y, con el dedo, dibuja de izquierda ' +
        'a derecha qué tan contento estaba: arriba si estaba muy contento, abajo si estaba triste.'
    : 'Acuérdate de cómo te sentías mientras jugabas, no ahora. Con el dedo, dibuja la línea de ' +
        'izquierda a derecha, desde que empezaste a jugar hasta el final. Los dibujos de abajo te ' +
        'recuerdan qué pasó. Si un pedazo quedó mal, vuelve a pasar el dedo por ahí.';
}

export const mountTracing: MountScreen = (root, go) => {
  const plan = takePlan();
  if (!plan) {
    // Se llegó sin pasar por la pantalla de inicio (p. ej. al recargar).
    queueMicrotask(() => go('setup'));
    return () => {};
  }

  const { config } = plan;
  // Cambian al reiniciar la sesión desde las opciones del investigador.
  let inicio = isoLocal(new Date());
  let t0 = performance.now();
  const msNow = () => performance.now() - t0;

  const items: Item[] = [
    ...(config.practica
      ? [{ dimension: { ...PRACTICE_DIMENSION }, practica: true, duracionS: PRACTICE_DURATION, marcadores: VINETAS }]
      : []),
    ...plan.orden.map((dimension) => ({
      dimension,
      practica: false,
      duracionS: config.duracionS,
      marcadores: config.marcadores,
    })),
  ];
  let practicaRec: DimensionRecord | null = null;
  const dimensiones: DimensionRecord[] = [];

  // ------------------------------------------------------------------------
  // DOM
  // ------------------------------------------------------------------------
  const el = document.createElement('section');
  el.className = 'kid-screen tracing tet-tracing';
  // La tira del eje mide lo que necesitan sus etiquetas (trace/render.ts).
  el.style.setProperty('--axis-h', `${AXIS_HEIGHT}px`);
  el.innerHTML = `
    <header class="tr-top">
      <h1 class="tr-q"></h1>
      <span class="pill"></span>
    </header>
    <div class="tr-track">
      <div class="tr-ylab" aria-hidden="true">
        <span class="tr-label tr-high"></span>
        <span class="tr-dots">
          <span class="dot" style="--d:30px"></span>
          <span class="dot" style="--d:22px"></span>
          <span class="dot" style="--d:15px"></span>
          <span class="dot" style="--d:9px"></span>
        </span>
        <span class="tr-label tr-low"></span>
      </div>
      <canvas class="tr-graph" aria-label="Área para dibujar la línea de toda la sesión"></canvas>
      <canvas class="tet-axis"
        aria-label="Escala de minutos de la sesión y momentos importantes. Tócalos para leer su nombre."></canvas>
    </div>
    <footer class="tr-bottom">
      <button type="button" class="btn kid" id="tr-repetir">↺ Repetir</button>
      <button type="button" class="btn kid" id="tr-deshacer">↶ Deshacer</button>
      <span class="tr-msg" aria-live="polite"></span>
      <button type="button" class="btn kid" id="tr-keep" hidden>Seguir dibujando</button>
      <button type="button" class="btn primary kid" id="tr-next">Listo</button>
    </footer>
    <div class="tr-intro" role="dialog" aria-modal="true">
      <div class="tr-intro-box">
        <p class="big tr-intro-q"></p>
        <p class="tr-intro-p"></p>
        <button type="button" class="btn primary kid" id="tr-go">¡Vamos!</button>
      </div>
    </div>
    <div class="tr-intro tr-check" role="dialog" aria-modal="true" aria-labelledby="tr-check-t" hidden>
      <div class="tr-intro-box tr-check-box">
        <p class="big tr-intro-q" id="tr-check-t">Resultado de la práctica</p>
        <canvas class="tr-check-graph" aria-label="Línea del niño y la historia del gatito"></canvas>
        <p class="tr-check-legend"><span class="tr-key tr-key-trace"></span> Línea del niño
          <span class="tr-key tr-key-ref"></span> Historia del gatito</p>
        <p class="tr-check-r"></p>
        <div class="row tr-admin-actions">
          <button type="button" class="btn kid" id="tr-check-repetir">↺ Repetir la práctica</button>
          <button type="button" class="btn primary kid" id="tr-check-seguir">Seguir con las preguntas</button>
        </div>
      </div>
    </div>
    <div class="tr-rotate" aria-live="polite">
      <span class="tr-rotate-icon" aria-hidden="true">↻</span>
      <p class="big">Gira la tablet</p>
    </div>
    <div class="tr-intro tr-admin" role="dialog" aria-modal="true" aria-labelledby="tr-admin-t" hidden>
      <div class="tr-intro-box tr-admin-box">
        <p class="big tr-intro-q" id="tr-admin-t">Opciones del investigador</p>
        <p class="tr-intro-p tr-admin-p"></p>
        <div class="row tr-admin-actions">
          <button type="button" class="btn kid" id="tr-admin-seguir">Seguir con la sesión</button>
          <button type="button" class="btn danger kid" id="tr-admin-fin">Terminar la sesión aquí</button>
        </div>
        <div class="row tr-admin-actions tr-admin-reset-row">
          <button type="button" class="btn danger" id="tr-admin-reset">↺ Reiniciar todo sin guardar</button>
        </div>
        <p class="tr-admin-reset-note" hidden>Se borra lo trazado en esta sesión (también lo ya guardado en el
          dispositivo) y se empieza otra vez desde el principio. Toca otra vez para confirmar.</p>
      </div>
    </div>
  `;
  root.append(el);

  const q = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
  const question = q('.tr-q');
  const pill = q('.pill');
  const high = q('.tr-high');
  const low = q('.tr-low');
  const graph = q<HTMLCanvasElement>('.tr-graph');
  const axis = q<HTMLCanvasElement>('.tet-axis');
  const btnRepetir = q<HTMLButtonElement>('#tr-repetir');
  const btnDeshacer = q<HTMLButtonElement>('#tr-deshacer');
  const btnKeep = q<HTMLButtonElement>('#tr-keep');
  const btnNext = q<HTMLButtonElement>('#tr-next');
  const msg = q('.tr-msg');
  const intro = q('.tr-intro');
  const introQ = q('.tr-intro-q');
  const introP = q('.tr-intro-p');
  const btnGo = q<HTMLButtonElement>('#tr-go');
  const check = q('.tr-check');
  const checkGraph = q<HTMLCanvasElement>('.tr-check-graph');
  const checkR = q('.tr-check-r');
  const btnCheckRepetir = q<HTMLButtonElement>('#tr-check-repetir');
  const btnCheckSeguir = q<HTMLButtonElement>('#tr-check-seguir');
  const admin = q('.tr-admin');
  const adminP = q('.tr-admin-p');
  const btnAdminSeguir = q<HTMLButtonElement>('#tr-admin-seguir');
  const btnAdminFin = q<HTMLButtonElement>('#tr-admin-fin');
  const btnAdminReset = q<HTMLButtonElement>('#tr-admin-reset');
  const resetNote = q('.tr-admin-reset-note');

  // ------------------------------------------------------------------------
  // Estado de la dimensión en curso
  // ------------------------------------------------------------------------
  let idx = 0;
  let item = items[0]!;
  let rec = new TraceRecorder(item.duracionS);
  /** Momento en que el niño pulsó «¡Vamos!»; de ahí se mide el tiempo de respuesta. */
  let introAt: number | null = null;
  /** «Listo» ya avisó que falta un pedazo; el siguiente toque acepta la línea así. */
  let confirmPending = false;
  /** Trazos de los intentos borrados con «Repetir» en esta dimensión: se siguen contando. */
  let trazosDescartados = 0;
  let palette: Palette = readPalette();
  let fuente = fuenteTexto();
  let frame: number | null = null;

  function fuenteTexto(): string {
    return getComputedStyle(document.documentElement).getPropertyValue('--font-text').trim();
  }

  // ------------------------------------------------------------------------
  // Dibujo
  // ------------------------------------------------------------------------
  function render() {
    frame = null;
    const g = fitCanvas(graph);
    if (g) {
      // Los huecos se marcan solo cuando ya hay algo dibujado: antes del primer trazo, el eje
      // entero sería una franja roja.
      const huecos = rec.trazos > 0 ? rec.huecos() : [];
      drawSession(
        g.ctx,
        g.w,
        g.h,
        { duration: rec.duration, values: rec.trace.values, marcadores: item.marcadores, huecos },
        palette,
      );
    }
    const a = fitCanvas(axis);
    if (a) {
      drawAxis(a.ctx, a.w, a.h, { duration: rec.duration, marcadores: item.marcadores, fuente }, palette);
    }
  }

  /** Un dibujo por cuadro: el dedo genera muchos más eventos que cuadros. */
  function scheduleRender() {
    if (frame === null) frame = requestAnimationFrame(render);
  }

  function stopRender() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function drawCheck() {
    if (check.hidden || !practicaRec) return;
    const c = fitCanvas(checkGraph);
    if (c) drawMini(c.ctx, c.w, c.h, practicaRec.valores, practicaRec.duracionS, palette, VINETAS, expectedAt);
  }

  const ro = new ResizeObserver(() => {
    render();
    drawCheck();
  });
  ro.observe(graph);
  ro.observe(axis);
  ro.observe(checkGraph);

  // El tema puede cambiar durante la sesión.
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const onTheme = () => {
    palette = readPalette();
    fuente = fuenteTexto();
    render();
    drawCheck();
  };
  mql.addEventListener('change', onTheme);

  function setMsg(text: string) {
    msg.textContent = text;
  }

  function hideConfirm() {
    confirmPending = false;
    btnKeep.hidden = true;
    btnNext.textContent = 'Listo';
  }

  function updateControls() {
    // «Listo» está deshabilitado mientras el dedo está abajo (SPEC-tet §8.6).
    btnNext.disabled = rec.dibujando;
    btnDeshacer.disabled = !rec.puedeDeshacer || rec.dibujando;
    btnRepetir.disabled = rec.trazos === 0 || rec.dibujando;
    if (btnRepetir.disabled) cancelRepetir();
  }

  // ------------------------------------------------------------------------
  // El dedo sobre el lienzo: cada gesto es un trazo (SPEC-tet §8.4)
  // ------------------------------------------------------------------------
  let drawing = false;
  const punto = (ev: PointerEvent) => {
    const r = graph.getBoundingClientRect();
    return {
      t: timeFromX(ev.clientX - r.left, rec.duration, r.width),
      v: valueFromY(ev.clientY - r.top, r.height),
    };
  };

  graph.addEventListener('pointerdown', (ev) => {
    if (!intro.hidden || !admin.hidden || !check.hidden) return;
    ev.preventDefault();
    graph.setPointerCapture(ev.pointerId);
    drawing = true;
    hideConfirm();
    setMsg('');
    const p = punto(ev);
    rec.begin(p.t, p.v, msNow());
    updateControls();
    scheduleRender();
  });

  graph.addEventListener('pointermove', (ev) => {
    if (!drawing) return;
    ev.preventDefault();
    const p = punto(ev);
    rec.move(p.t, p.v, msNow());
    scheduleRender();
  });

  const liftFinger = () => {
    if (!drawing) return;
    drawing = false;
    rec.end();
    updateControls();
    scheduleRender();
  };
  graph.addEventListener('pointerup', liftFinger);
  graph.addEventListener('pointercancel', liftFinger);
  graph.addEventListener('lostpointercapture', liftFinger);

  // ------------------------------------------------------------------------
  // Tocar un marcador: dice su nombre, por si la etiqueta no cupo (SPEC-tet §8.3)
  // ------------------------------------------------------------------------
  let avisoMarcador: ReturnType<typeof setTimeout> | null = null;
  axis.addEventListener('pointerdown', (ev) => {
    if (!intro.hidden || !admin.hidden || !check.hidden) return;
    const r = axis.getBoundingClientRect();
    const x = ev.clientX - r.left;
    let cerca: Marcador | null = null;
    let dist = TOQUE_MARCADOR_PX;
    for (const m of item.marcadores) {
      const d = Math.abs(xFromTime(m.t, rec.duration, r.width) - x);
      if (d <= dist) {
        dist = d;
        cerca = m;
      }
    }
    if (!cerca) return;
    ev.preventDefault();
    setMsg(`${cerca.icono ?? ''} ${cerca.etiqueta}`.trim());
    if (avisoMarcador !== null) clearTimeout(avisoMarcador);
    avisoMarcador = setTimeout(() => {
      avisoMarcador = null;
      if (!confirmPending) setMsg('');
    }, AVISO_MARCADOR_MS);
  });

  // ------------------------------------------------------------------------
  // «Deshacer» y «Repetir» (SPEC-tet §8.4)
  // ------------------------------------------------------------------------
  btnDeshacer.addEventListener('click', () => {
    if (rec.dibujando || !rec.undo()) return;
    hideConfirm();
    setMsg('');
    updateControls();
    render();
  });

  let repetirPending = false;
  function cancelRepetir() {
    repetirPending = false;
    btnRepetir.textContent = '↺ Repetir';
    btnRepetir.classList.remove('danger');
  }

  btnRepetir.addEventListener('click', () => {
    if (rec.dibujando || rec.trazos === 0) return;
    if (!repetirPending) {
      repetirPending = true;
      btnRepetir.textContent = '¿Borrar todo? Toca otra vez';
      btnRepetir.classList.add('danger');
      return;
    }
    cancelRepetir();
    // Los trazos del intento que se borra se siguen contando en la dimensión.
    trazosDescartados += rec.trazos;
    rec.reset();
    hideConfirm();
    setMsg('');
    updateControls();
    render();
  });

  // ------------------------------------------------------------------------
  // «Listo» (SPEC-tet §8.6)
  // ------------------------------------------------------------------------
  btnNext.addEventListener('click', () => {
    if (rec.dibujando) return;
    const estado = rec.check();
    if (estado === 'vacia') {
      setMsg(MSG.vacia);
      return;
    }
    if (estado === 'incompleta' && !confirmPending) {
      setMsg(MSG.incompleta);
      confirmPending = true;
      btnKeep.hidden = false;
      btnNext.textContent = 'Seguir así';
      // Los tramos que faltan se resaltan al mostrar el mensaje.
      render();
      return;
    }
    finishItem();
  });

  btnKeep.addEventListener('click', () => {
    hideConfirm();
    setMsg('');
  });

  // ------------------------------------------------------------------------
  // Paso de una dimensión a la siguiente
  // ------------------------------------------------------------------------
  function startItem(i: number) {
    idx = i;
    item = items[i]!;
    // Cada dimensión empieza en blanco (SPEC-tet §8.4).
    rec = new TraceRecorder(item.duracionS);
    introAt = null;
    drawing = false;
    trazosDescartados = 0;

    question.textContent = item.dimension.pregunta;
    high.textContent = item.dimension.etiquetaSuperior;
    low.textContent = item.dimension.etiquetaInferior;
    pill.classList.toggle('practice', item.practica);
    const n = items.slice(0, i + 1).filter((it) => !it.practica).length;
    pill.textContent = item.practica ? 'Práctica' : `${n} de ${plan!.orden.length}`;
    graph.setAttribute('aria-label', `Área para dibujar la línea: ${item.dimension.pregunta}`);

    cancelRepetir();
    hideConfirm();
    setMsg('');
    updateControls();

    introQ.textContent = item.dimension.pregunta;
    introP.textContent = instruction(item.practica);
    intro.hidden = false;
    btnGo.focus();
    requestAnimationFrame(render);
  }

  btnGo.addEventListener('click', () => {
    intro.hidden = true;
    introAt = performance.now();
    render();
  });

  function finishItem() {
    const tiempo = introAt === null ? null : (performance.now() - introAt) / 1000;
    const r = rec.toRecord(item.dimension, tiempo);
    r.pasadas += trazosDescartados;
    if (item.practica) {
      r.correlacion = practiceCorrelation(r.valores);
      // Los trazos de los intentos anteriores de la práctica también se acumulan.
      r.pasadas += practicaPrevia.trazos;
      practicaRec = r;
    } else dimensiones.push(r);
    save();
    if (item.practica) showCheck();
    else nextItem();
  }

  function nextItem() {
    if (idx + 1 < items.length) startItem(idx + 1);
    else endSession();
  }

  // ------------------------------------------------------------------------
  // Resultado de la práctica: el investigador ve si el niño entendió la tarea
  // antes de pasar a las preguntas, y puede repetirla.
  // ------------------------------------------------------------------------
  /** Trazos de los intentos de práctica ya descartados con «Repetir la práctica». */
  const practicaPrevia = { trazos: 0 };

  function showCheck() {
    const corr = practicaRec?.correlacion ?? null;
    checkR.textContent = interpretCorrelation(corr, REFERENCIA_GATITO);
    checkR.dataset.nivel = correlationLevel(corr);
    check.hidden = false;
    btnCheckSeguir.focus();
    requestAnimationFrame(drawCheck);
  }

  btnCheckRepetir.addEventListener('click', () => {
    if (check.hidden || !practicaRec) return;
    // El intento anterior queda guardado hasta que el nuevo lo reemplace (si la sesión se
    // termina antes, no se pierde); sus trazos se suman al nuevo.
    practicaPrevia.trazos = practicaRec.pasadas;
    check.hidden = true;
    startItem(idx);
  });

  btnCheckSeguir.addEventListener('click', () => {
    if (check.hidden) return;
    check.hidden = true;
    nextItem();
  });

  // ------------------------------------------------------------------------
  // Guardado en IndexedDB al terminar la práctica y cada dimensión (SPEC-tet §12).
  // Los guardados se encadenan para que terminen en orden; un fallo no interrumpe al niño,
  // pero la pantalla final lo avisa.
  // ------------------------------------------------------------------------
  let saveChain: Promise<boolean> = Promise.resolve(true);
  function save() {
    const stored = toStored(currentSession(), plan!.orden.length);
    saveChain = saveChain.then(() =>
      putSession(stored).then(
        () => true,
        (err: unknown) => {
          console.error('No se pudo guardar la sesión en IndexedDB', err);
          return false;
        },
      ),
    );
  }

  function currentSession(): SessionData {
    return buildSession({ config, inicio, practica: practicaRec, dimensiones });
  }

  /** `antes`: el investigador terminó la sesión sin responder todas las dimensiones. */
  function endSession(antes = false) {
    setFinished({
      session: currentSession(),
      guardado: saveChain,
      totalDimensiones: plan!.orden.length,
      terminadaAntes: antes,
    });
    go('done');
  }

  // ------------------------------------------------------------------------
  // Salida del investigador: mantener pulsado el indicador «2 de 4» (o «Práctica»)
  // ------------------------------------------------------------------------
  const LONG_PRESS_MS = 2000;
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPress = () => {
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = null;
  };
  pill.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    cancelPress();
    pressTimer = setTimeout(openAdmin, LONG_PRESS_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) pill.addEventListener(type, cancelPress);
  pill.addEventListener('contextmenu', (ev) => ev.preventDefault());

  function openAdmin() {
    pressTimer = null;
    // Si el dedo quedó abajo, el trazo se cierra: lo dibujado hasta aquí se conserva.
    liftFinger();
    const total = plan!.orden.length;
    const hechas = dimensiones.length;
    adminP.textContent =
      `Quedaron guardadas ${hechas} de ${total} ${total === 1 ? 'dimensión' : 'dimensiones'}` +
      `${practicaRec ? ' y la práctica' : ''}. Si terminas aquí, la dimensión en curso no se guarda.`;
    cancelReset();
    admin.hidden = false;
    btnAdminSeguir.focus();
  }

  btnAdminSeguir.addEventListener('click', () => {
    cancelReset();
    admin.hidden = true;
    (intro.hidden ? btnNext : btnGo).focus();
  });
  btnAdminFin.addEventListener('click', () => {
    admin.hidden = true;
    endSession(true);
  });

  // ------------------------------------------------------------------------
  // Reinicio total: borra todo lo de esta sesión (también lo ya guardado) y empieza de
  // nuevo desde la práctica o la primera dimensión. Confirmación en dos toques.
  // ------------------------------------------------------------------------
  let resetPending = false;
  function cancelReset() {
    resetPending = false;
    resetNote.hidden = true;
    btnAdminReset.textContent = '↺ Reiniciar todo sin guardar';
  }

  btnAdminReset.addEventListener('click', () => {
    if (!resetPending) {
      resetPending = true;
      resetNote.hidden = false;
      btnAdminReset.textContent = 'Sí, borrar todo y reiniciar';
      return;
    }
    cancelReset();
    admin.hidden = true;
    check.hidden = true;
    // Lo guardado (práctica y dimensiones terminadas) se borra después de los guardados pendientes.
    const id = sessionId({ inicio, participante: config.participante });
    saveChain = saveChain.then(() =>
      deleteSession(id).then(
        () => true,
        (err: unknown) => {
          console.error('No se pudo borrar la sesión reiniciada de IndexedDB', err);
          return false;
        },
      ),
    );
    inicio = isoLocal(new Date());
    t0 = performance.now();
    practicaRec = null;
    dimensiones.length = 0;
    practicaPrevia.trazos = 0;
    startItem(0);
  });

  // Mantener la pantalla encendida durante la sesión (SPEC-tet §8.7).
  const awake = new ScreenAwake();
  awake.start();

  startItem(0);

  return () => {
    cancelPress();
    if (avisoMarcador !== null) clearTimeout(avisoMarcador);
    awake.stop();
    stopRender();
    ro.disconnect();
    mql.removeEventListener('change', onTheme);
  };
};
