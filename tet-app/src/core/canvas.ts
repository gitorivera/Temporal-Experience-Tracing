// Geometría y canvas comunes a las dos apps: paso de píxeles a valor y a tiempo, paleta del tema
// y ajuste del canvas a su tamaño en pantalla.
// Todo se dibuja en píxeles CSS; el contexto ya viene escalado por devicePixelRatio.

/** Margen vertical de la gráfica (SPEC-tet-video §7.3). */
export const GRAPH_PAD_Y = 14;
/**
 * Margen horizontal, igual en la gráfica y en lo que vaya debajo (línea de tiempo en TET-Kid, eje
 * de minutos en TET): así la misma x es el mismo instante en ambas y los extremos caben enteros.
 */
export const PAD_X = 20;
export const TRACE_WIDTH = 6;

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

/** valor = clamp(1 − (y − padding) / (alto − 2·padding), 0, 1). */
export function valueFromY(y: number, height: number, pad = GRAPH_PAD_Y): number {
  const span = height - 2 * pad;
  return span > 0 ? clamp(1 - (y - pad) / span, 0, 1) : 0.5;
}

export function yFromValue(v: number, height: number, pad = GRAPH_PAD_Y): number {
  return pad + (1 - v) * (height - 2 * pad);
}

export function xFromTime(t: number, duration: number, width: number, padX = PAD_X): number {
  const f = duration > 0 ? clamp(t / duration, 0, 1) : 0;
  return padX + f * Math.max(0, width - 2 * padX);
}

export function timeFromX(x: number, duration: number, width: number, padX = PAD_X): number {
  const span = width - 2 * padX;
  return span > 0 ? clamp((x - padX) / span, 0, 1) * duration : 0;
}

export interface Palette {
  panel: string;
  ink: string;
  muted: string;
  line: string;
  sun: string;
  sea: string;
  trace: string;
  /** Rojo de aviso: los tramos sin dibujar de TET. */
  danger: string;
}

export function readPalette(el: Element = document.documentElement): Palette {
  const s = getComputedStyle(el);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    panel: v('--panel'),
    ink: v('--ink'),
    muted: v('--muted'),
    line: v('--line'),
    sun: v('--sun'),
    sea: v('--sea'),
    trace: v('--trace'),
    danger: v('--danger'),
  };
}

/** Ajusta el tamaño interno del canvas a su tamaño en pantalla y devuelve el contexto escalado. */
export function fitCanvas(c: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (c.width !== bw || c.height !== bh) {
    c.width = bw;
    c.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
