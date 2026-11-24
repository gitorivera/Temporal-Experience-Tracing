// El lienzo de TET: la sesión completa (SPEC-tet §8.1–§8.3). Dos dibujos que comparten el mismo
// origen y el mismo ancho, así que la misma x es el mismo instante en los dos:
//   - `drawSession`: el fondo, los huecos, las líneas de los marcadores y la curva.
//   - `drawAxis`: la escala de minutos y los marcadores con su ícono y su etiqueta.
// Todo en píxeles CSS; el contexto ya viene escalado por devicePixelRatio.
import { PAD_X, TRACE_WIDTH, xFromTime, yFromValue, type Palette } from '../../core/canvas';
import { HZ } from '../../core/trace';
import { labelVisible, ticks, type Marcador } from '../axis';
import type { Hueco } from './recorder';

/**
 * Alto de la tira del eje: la marca (10 px) y su número, el ícono del marcador y su etiqueta.
 * Si se achica, las etiquetas se cortan por abajo.
 */
export const AXIS_HEIGHT = 80;
const TICK_LARGA = 10;
const TICK_CORTA = 5;

export interface SessionGraph {
  duration: number;
  values: ArrayLike<number>;
  marcadores: readonly Marcador[];
  /**
   * Tramos sin dibujar que se pintan en rojo claro. La pantalla pasa `[]` mientras el niño no
   * haya dibujado nada, para no mostrarle la pantalla entera en rojo antes de empezar.
   */
  huecos: readonly Hueco[];
}

export function drawSession(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: SessionGraph,
  p: Palette,
): void {
  ctx.clearRect(0, 0, w, h);
  const x = (t: number) => xFromTime(t, s.duration, w);
  const y = (v: number) => yFromValue(v, h);

  // Tramos sin dibujar: franja rosada con los bordes marcados, para que se vean sobre el fondo
  // oscuro del tema de noche (un relleno suelto ahí se ve gris).
  if (s.huecos.length > 0) {
    ctx.save();
    for (const g of s.huecos) {
      const x0 = x(g.desde);
      const ancho = Math.max(2, x(g.hasta) - x0);
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = p.danger;
      ctx.fillRect(x0, 0, ancho, h);
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = p.danger;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x0 + 1, 0);
      ctx.lineTo(x0 + 1, h);
      ctx.moveTo(x0 + ancho - 1, 0);
      ctx.lineTo(x0 + ancho - 1, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5 líneas horizontales: 0, 0,25, 0,5, 0,75, 1.
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  for (let k = 0; k <= 4; k++) {
    const yy = Math.round(y(k / 4)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
  }

  // Marcadores: líneas verticales punteadas de arriba abajo.
  if (s.marcadores.length > 0) {
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = p.muted;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.5;
    for (const m of s.marcadores) {
      const xx = x(m.t);
      ctx.beginPath();
      ctx.moveTo(xx, 0);
      ctx.lineTo(xx, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawCurve(ctx, w, h, s.values, s.duration, p.trace, TRACE_WIDTH);
}

/**
 * La curva, cortada donde no hay datos. Una sesión larga tiene decenas de miles de muestras y la
 * pantalla no llega a 2 000 píxeles: se recorre con un salto que deja como mucho dos puntos por
 * píxel. Los huecos exactos los dibuja `drawSession` con los tramos que calcula el grabador.
 */
function drawCurve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  values: ArrayLike<number>,
  duration: number,
  color: string,
  width: number,
): void {
  const salto = Math.max(1, Math.floor(values.length / Math.max(1, (w - 2 * PAD_X) * 2)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  let abierto = false;
  for (let i = 0; i < values.length; i += salto) {
    const v = values[i]!;
    if (Number.isNaN(v)) {
      abierto = false;
      continue;
    }
    const xx = xFromTime(i / HZ, duration, w);
    const yy = yFromValue(v, h);
    if (abierto) ctx.lineTo(xx, yy);
    else {
      ctx.moveTo(xx, yy);
      // Un punto suelto también se ve (lineCap round con un segmento de largo 0).
      ctx.lineTo(xx, yy);
      abierto = true;
    }
  }
  ctx.stroke();
}

/** Texto centrado en x, corrido lo necesario para que no se salga del lienzo. */
function centrado(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, w: number): void {
  const mitad = ctx.measureText(texto).width / 2;
  ctx.fillText(texto, Math.min(Math.max(x, mitad + 2), w - mitad - 2), y);
}

export interface AxisView {
  duration: number;
  marcadores: readonly Marcador[];
  /** Fuente de los textos, p. ej. "'Nunito', sans-serif". */
  fuente: string;
}

/** La escala de minutos y, debajo, los marcadores con su ícono y su etiqueta. */
export function drawAxis(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  a: AxisView,
  p: Palette,
): void {
  ctx.clearRect(0, 0, w, h);
  const x = (t: number) => xFromTime(t, a.duration, w);

  // Línea del eje y sus marcas.
  const y0 = 0.5;
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(0, y0);
  ctx.lineTo(w, y0);
  ctx.stroke();

  ctx.fillStyle = p.muted;
  ctx.font = `600 13px ${a.fuente}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const marca of ticks(a.duration)) {
    const xx = Math.round(x(marca.t)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(xx, y0);
    ctx.lineTo(xx, y0 + (marca.etiqueta ? TICK_LARGA : TICK_CORTA));
    ctx.stroke();
    if (marca.etiqueta) centrado(ctx, marca.etiqueta, xx, y0 + TICK_LARGA + 3, w);
  }

  // Marcadores: la etiqueta se muestra si cabe sin montarse sobre la anterior.
  ctx.font = `600 12px ${a.fuente}`;
  const anchos = a.marcadores.map((m) => ctx.measureText(m.etiqueta).width);
  const visibles = labelVisible(a.marcadores, a.duration, w, 40, anchos);
  const yIcono = y0 + TICK_LARGA + 22;
  for (let i = 0; i < a.marcadores.length; i++) {
    const m = a.marcadores[i]!;
    const xx = x(m.t);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `20px ${a.fuente}`;
    ctx.fillStyle = p.ink;
    centrado(ctx, m.icono ?? '•', xx, yIcono, w);
    if (visibles[i]) {
      ctx.font = `600 12px ${a.fuente}`;
      ctx.fillStyle = p.muted;
      centrado(ctx, m.etiqueta, xx, yIcono + 26, w);
    }
  }
}

/**
 * Miniatura de una curva para la pantalla final (SPEC-tet §11), con los marcadores debajo y, en la
 * práctica, la curva esperada punteada.
 */
export function drawMini(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  values: ArrayLike<number>,
  duration: number,
  p: Palette,
  marcadores: readonly Marcador[] = [],
  referencia?: (t: number) => number,
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = p.line;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const base = Math.round(h - 0.5) + 0.5;
  ctx.beginPath();
  ctx.moveTo(0, base);
  ctx.lineTo(w, base);
  ctx.stroke();

  if (marcadores.length > 0) {
    ctx.save();
    ctx.strokeStyle = p.muted;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([3, 3]);
    for (const m of marcadores) {
      const xx = xFromTime(m.t, duration, w, 2);
      ctx.beginPath();
      ctx.moveTo(xx, 0);
      ctx.lineTo(xx, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (referencia) {
    ctx.save();
    ctx.strokeStyle = p.muted;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (let k = 0; k <= 120; k++) {
      const t = (k / 120) * duration;
      const xx = xFromTime(t, duration, w, 2);
      const yy = yFromValue(referencia(t), h, 3);
      if (k === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawCurveMini(ctx, w, h, values, duration, p.trace);
}

function drawCurveMini(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  values: ArrayLike<number>,
  duration: number,
  color: string,
): void {
  const salto = Math.max(1, Math.floor(values.length / Math.max(1, w * 2)));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  let abierto = false;
  for (let i = 0; i < values.length; i += salto) {
    const v = values[i]!;
    if (Number.isNaN(v)) {
      abierto = false;
      continue;
    }
    const xx = xFromTime(i / HZ, duration, w, 2);
    const yy = yFromValue(v, h, 3);
    if (abierto) ctx.lineTo(xx, yy);
    else {
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx, yy);
      abierto = true;
    }
  }
  ctx.stroke();
}
