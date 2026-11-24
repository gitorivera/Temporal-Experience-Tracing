import { describe, expect, it } from 'vitest';
import { expectedAt, practiceCorrelation, PRACTICE_DURATION, VINETAS } from '../src/tet/practice';
import { marcadoresValidos } from '../src/tet/axis';
import { bufferLength, HZ } from '../src/core/trace';
import { cosineAt } from '../src/core/practice';

describe('práctica de TET: la historieta (SPEC-tet §9)', () => {
  it('son 8 viñetas dentro del eje de 10 minutos, en orden', () => {
    expect(VINETAS.length).toBe(8);
    expect(PRACTICE_DURATION).toBe(600);
    expect(marcadoresValidos(VINETAS, PRACTICE_DURATION).length).toBe(8);
    for (let i = 1; i < VINETAS.length; i++) {
      expect(VINETAS[i]!.t).toBeGreaterThan(VINETAS[i - 1]!.t);
    }
  });

  it('todas tienen ícono, etiqueta y un valor entre 0 y 1', () => {
    for (const v of VINETAS) {
      expect(v.icono).toBeTruthy();
      expect(v.etiqueta.length).toBeGreaterThan(0);
      expect(v.v).toBeGreaterThanOrEqual(0);
      expect(v.v).toBeLessThanOrEqual(1);
    }
  });

  it('la curva pasa exactamente por cada viñeta', () => {
    for (const v of VINETAS) expect(expectedAt(v.t)).toBeCloseTo(v.v, 12);
  });

  it('fuera del eje se queda en el valor del extremo', () => {
    expect(expectedAt(-10)).toBeCloseTo(VINETAS[0]!.v, 12);
    expect(expectedAt(900)).toBeCloseTo(VINETAS[VINETAS.length - 1]!.v, 12);
  });

  it('sube y baja: tiene al menos tres cambios de dirección', () => {
    let cambios = 0;
    let subiendo = expectedAt(1) > expectedAt(0);
    for (let t = 2; t <= PRACTICE_DURATION; t++) {
      const s = expectedAt(t) > expectedAt(t - 1);
      if (s !== subiendo) {
        cambios++;
        subiendo = s;
      }
    }
    expect(cambios).toBeGreaterThanOrEqual(3);
  });

  it('es la interpolación con coseno de core', () => {
    const keys = VINETAS.map((v) => [v.t, v.v] as const);
    for (const t of [0, 37, 120, 285, 410, 599]) {
      expect(expectedAt(t)).toBeCloseTo(cosineAt(keys, t), 12);
    }
  });
});

describe('práctica de TET: correlación', () => {
  /** Buffer de la práctica a partir de una función del tiempo. */
  function buffer(f: (t: number) => number): number[] {
    const n = bufferLength(PRACTICE_DURATION);
    return Array.from({ length: n }, (_, i) => f(i / HZ));
  }

  it('un trazo igual a la curva da correlación 1', () => {
    expect(practiceCorrelation(buffer(expectedAt))).toBeCloseTo(1, 12);
  });

  it('un trazo al revés da correlación −1', () => {
    expect(practiceCorrelation(buffer((t) => 1 - expectedAt(t)))).toBeCloseTo(-1, 12);
  });

  it('una línea plana no da correlación', () => {
    expect(practiceCorrelation(buffer(() => 0.5))).toBeNull();
  });

  it('con menos de 10 puntos devuelve null', () => {
    const vals = buffer(expectedAt).map((v, i) => (i < 9 ? v : NaN));
    expect(practiceCorrelation(vals)).toBeNull();
  });

  it('un trazo parcial pero parecido sigue dando correlación alta', () => {
    const vals = buffer(expectedAt).map((v, i) => (i / HZ > 400 ? NaN : v));
    const r = practiceCorrelation(vals);
    expect(r).not.toBeNull();
    expect(r!).toBeGreaterThan(0.9);
  });
});
