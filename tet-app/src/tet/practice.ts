// Práctica de TET (SPEC-tet §9): una historieta de 8 viñetas sobre un eje de 10 minutos, con una
// curva conocida detrás. Es del mismo tipo que la tarea de verdad (retrospectiva, sobre un eje con
// marcadores), así que sirve para ver si el niño entendió. Sin DOM.
import { cosineAt, correlationAgainst, type CurveKey } from '../core/practice';
import type { Marcador } from './axis';

/**
 * Lo que el trazo de la práctica debería seguir, para la frase de la correlación
 * (`interpretCorrelation` de core/summary.ts).
 */
export const REFERENCIA_GATITO = 'lo que le pasaba al gatito';

/** Eje de la práctica: 10 minutos. */
export const PRACTICE_DURATION = 600;

export const PRACTICE_DIMENSION = {
  nombre: 'Práctica',
  pregunta: '¿Qué tan contento estaba el gatito?',
  etiquetaInferior: 'Triste',
  etiquetaSuperior: 'Felicísimo',
} as const;

/** Una viñeta de la historieta: lo que pasó y qué tan contento estaba el gatito (0 a 1). */
export interface Vineta extends Marcador {
  v: number;
}

export const VINETAS: readonly Vineta[] = [
  { t: 0, icono: '🏠', etiqueta: 'Se despertó', v: 0.45 },
  { t: 75, icono: '🧶', etiqueta: 'Jugó con la lana', v: 0.8 },
  { t: 150, icono: '🐦', etiqueta: 'Vio un pájaro', v: 0.95 },
  { t: 240, icono: '☔', etiqueta: 'Empezó a llover', v: 0.35 },
  { t: 330, icono: '😿', etiqueta: 'Se mojó la cola', v: 0.1 },
  { t: 420, icono: '🥣', etiqueta: 'Le dieron comida', v: 0.65 },
  { t: 510, icono: '😴', etiqueta: 'Durmió una siesta', v: 0.5 },
  { t: 600, icono: '🤗', etiqueta: 'Llegó su amiga', v: 0.9 },
];

const KEYS: readonly CurveKey[] = VINETAS.map((v) => [v.t, v.v] as CurveKey);

/** Qué tan contento estaba el gatito en el segundo t (0 a 1), interpolado con coseno. */
export function expectedAt(t: number): number {
  return cosineAt(KEYS, t);
}

/** Correlación del trazo con la curva esperada; null con menos de 10 puntos. */
export function practiceCorrelation(values: ArrayLike<number>): number | null {
  return correlationAgainst(values, expectedAt);
}
