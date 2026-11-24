// Práctica: la curva conocida contra la que se compara el trazo. Lo genérico (interpolación con
// coseno y correlación contra una curva cualquiera) lo usan las dos apps; el perfil de velocidad
// de la pelota es de TET-Kid (SPEC-tet-video §10) y el de la historieta, de TET (SPEC-tet §9).
import { HZ } from './trace';

/** Punto (t, valor) de una curva conocida. */
export type CurveKey = readonly [number, number];

/**
 * Valor de la curva en t, interpolando con coseno entre los puntos dados (que deben ir ordenados
 * por t). Antes del primero y después del último, el valor del extremo.
 */
export function cosineAt(keys: readonly CurveKey[], t: number): number {
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i]!;
    if (t <= t1) {
      const [t0, v0] = keys[i - 1]!;
      const s = (1 - Math.cos((Math.PI * (t - t0)) / (t1 - t0))) / 2;
      return v0 + (v1 - v0) * s;
    }
  }
  return last[1];
}

export const PRACTICE_DURATION = 40;

export const PRACTICE_DIMENSION = {
  nombre: 'Práctica',
  pregunta: '¿Qué tan rápido iba la pelota?',
  etiquetaInferior: 'Lento',
  etiquetaSuperior: 'Rapidísimo',
} as const;

/** Puntos (t, velocidad) del perfil, interpolados con coseno. */
export const SPEED_KEYS: readonly CurveKey[] = [
  [0, 0.2], [7, 0.2], [12, 0.9], [19, 0.9], [24, 0.45], [30, 0.1], [35, 0.1], [40, 0.7],
];

/** Velocidad real de la pelota en el segundo t (0 a 1). */
export function speedAt(t: number): number {
  return cosineAt(SPEED_KEYS, t);
}

const DT = 0.05;
/** Recorrido sobre la pista por unidad de velocidad y segundo. */
const TRAVEL = 0.9;

// Distancia acumulada en cada múltiplo de DT, para que la posición sea determinista al saltar.
const CUMULATIVE: number[] = (() => {
  const steps = Math.ceil(PRACTICE_DURATION / DT);
  const out = [0];
  for (let k = 0; k < steps; k++) out.push(out[k]! + speedAt(k * DT) * DT);
  return out;
})();

/** Distancia recorrida hasta t: integración con paso de 0,05 s más el tramo parcial. */
export function distanceAt(t: number): number {
  const tt = Math.min(Math.max(t, 0), PRACTICE_DURATION);
  const k = Math.min(Math.floor(tt / DT + 1e-9), CUMULATIVE.length - 1);
  return CUMULATIVE[k]! + speedAt(k * DT) * (tt - k * DT);
}

/** Posición de la pelota en la pista (0 = izquierda, 1 = derecha); va y viene. */
export function ballPosition(t: number): number {
  const p = (distanceAt(t) * TRAVEL) % 2;
  return p <= 1 ? p : 2 - p;
}

/** Correlación de Pearson; null si hay menos de 2 puntos o alguna serie no varía. */
export function pearson(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i]!;
    my += ys[i]!;
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    sxy += a * b;
    sxx += a * a;
    syy += b * b;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/**
 * Correlación entre el trazo (índices no NaN) y la curva esperada en los mismos tiempos; null con
 * menos de 10 puntos. Cada app pasa la curva de su práctica.
 */
export function correlationAgainst(values: ArrayLike<number>, curva: (t: number) => number): number | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isNaN(v)) {
      xs.push(v);
      ys.push(curva(i / HZ));
    }
  }
  return xs.length < 10 ? null : pearson(xs, ys);
}

/** Correlación entre el trazo y la velocidad real de la pelota (práctica de TET-Kid). */
export function practiceCorrelation(values: ArrayLike<number>): number | null {
  return correlationAgainst(values, speedAt);
}

/**
 * Correlación de la práctica de un registro: la que guardó la app, o la de la pelota si el
 * registro no la trae (sesiones de TET-Kid guardadas antes de que existiera el campo).
 */
export function recordCorrelation(p: { valores: ArrayLike<number>; correlacion?: number | null }): number | null {
  return p.correlacion !== undefined ? p.correlacion : practiceCorrelation(p.valores);
}
