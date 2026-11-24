// Escala de minutos del eje de la sesión y colocación de los marcadores (SPEC-tet §8.2 y §8.3).
// Sin DOM: todo son cuentas y se prueba con Vitest.
import { xFromTime } from '../core/canvas';
import { formatTime } from '../core/time';

/** Un momento de la sesión que el niño ve debajo del eje. */
export interface Marcador {
  /** Segundos desde el inicio de la sesión. */
  t: number;
  etiqueta: string;
  icono?: string;
}

/** Pasos posibles entre marcas rotuladas, en segundos. */
export const PASOS_S: readonly number[] = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** Marcas pequeñas por cada marca rotulada. */
export const SUBMARCAS = 5;

/**
 * Paso entre marcas rotuladas: el más pequeño de `PASOS_S` que no deje más de 12 marcas. Para
 * cualquier sesión de más de un minuto esto cae siempre entre 6 y 12 marcas.
 */
export function tickStep(duration: number): number {
  for (const p of PASOS_S) {
    if (Math.floor(duration / p + 1e-9) + 1 <= 12) return p;
  }
  return PASOS_S[PASOS_S.length - 1]!;
}

export interface Marca {
  t: number;
  /** Texto de la marca; null en las marcas pequeñas. */
  etiqueta: string | null;
}

/** Texto de una marca rotulada. La unidad va solo en la primera (SPEC-tet §8.2). */
export function tickLabel(t: number, step: number, primera: boolean): string {
  if (step % 60 === 0) {
    const min = Math.round(t / 60);
    return primera ? `${min} min` : `${min}`;
  }
  return formatTime(t);
}

/** Marcas del eje: rotuladas cada `tickStep` y pequeñas cada quinta parte. */
export function ticks(duration: number): Marca[] {
  if (!(duration > 0)) return [];
  const step = tickStep(duration);
  const sub = step / SUBMARCAS;
  const out: Marca[] = [];
  const n = Math.floor(duration / sub + 1e-9);
  for (let k = 0; k <= n; k++) {
    const t = k * sub;
    const rotulada = k % SUBMARCAS === 0;
    out.push({ t, etiqueta: rotulada ? tickLabel(t, step, k === 0) : null });
  }
  return out;
}

/** Separación mínima entre dos etiquetas vecinas, en píxeles. */
export const SEPARACION_PX = 12;

/**
 * Cuáles marcadores muestran su etiqueta. Con `anchos` (el ancho medido de cada texto) se
 * comprueba que la etiqueta no se monte sobre la anterior; sin ellos se usa `minPx` como
 * distancia mínima entre marcadores rotulados. El ícono y la línea se dibujan siempre.
 */
export function labelVisible(
  marcadores: readonly Marcador[],
  duration: number,
  width: number,
  minPx = 40,
  anchos?: readonly number[],
): boolean[] {
  let ultimo = -Infinity;
  return marcadores.map((m, i) => {
    const x = xFromTime(m.t, duration, width);
    if (!anchos) {
      if (x - ultimo < minPx) return false;
      ultimo = x;
      return true;
    }
    const mitad = (anchos[i] ?? minPx) / 2;
    if (x - mitad < ultimo + SEPARACION_PX) return false;
    ultimo = x + mitad;
    return true;
  });
}

/** Marcadores dentro de [0, duración], en orden y sin los que no tengan un tiempo válido. */
export function marcadoresValidos(marcadores: readonly Marcador[], duration: number): Marcador[] {
  return marcadores
    .filter((m) => Number.isFinite(m.t) && m.t >= 0 && m.t <= duration)
    .slice()
    .sort((a, b) => a.t - b.t);
}
