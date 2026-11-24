import { describe, expect, it } from 'vitest';
import { MAX_DESHACER, TraceRecorder } from '../src/tet/trace/recorder';
import { HZ } from '../src/core/trace';
import type { Dimension } from '../src/core/state';

const DIM: Dimension = {
  nombre: 'Diversión',
  pregunta: '¿Cuánto te estabas divirtiendo?',
  etiquetaInferior: 'Nada',
  etiquetaSuperior: 'Muchísimo',
};

/**
 * Simula un trazo del dedo de `t0` a `t1`, con un punto cada 1/60 s de gesto (unos 60 puntos por
 * segundo de dedo, como un pointermove real).
 */
function trazo(rec: TraceRecorder, t0: number, t1: number, valueAt: (t: number) => number, pasos = 120): void {
  let ms = 0;
  rec.begin(t0, valueAt(t0), ms);
  for (let k = 1; k <= pasos; k++) {
    const t = t0 + ((t1 - t0) * k) / pasos;
    ms += 16;
    rec.move(t, valueAt(t), ms);
  }
  rec.end();
}

describe('TraceRecorder: el trazo retrospectivo (SPEC-tet §8.4)', () => {
  it('un trazo de principio a fin deja la línea completa', () => {
    const rec = new TraceRecorder(1200);
    trazo(rec, 0, 1200, (t) => t / 1200);
    expect(rec.trace.values.length).toBe(12001);
    expect(rec.coverage()).toBe(1);
    expect(rec.check()).toBe('completa');
    expect(rec.huecos()).toEqual([]);
    expect(rec.trazos).toBe(1);
    expect(rec.dibujando).toBe(false);
  });

  it('interpola entre los puntos del dedo', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, (t) => t / 600, 4);
    // Con 4 pasos solo hay 5 puntos de dedo, pero el buffer queda lleno e interpolado.
    expect(rec.coverage()).toBe(1);
    expect(rec.trace.values[Math.round(300 * HZ)]!).toBeCloseTo(0.5, 6);
  });

  it('dibujar hacia atrás también graba', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 600, 0, () => 0.8);
    expect(rec.coverage()).toBe(1);
    expect(rec.trace.values[0]!).toBeCloseTo(0.8, 12);
  });

  it('volver sobre un tramo lo sobrescribe', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, () => 0.2);
    trazo(rec, 200, 300, () => 0.9);
    expect(rec.trace.values[Math.round(250 * HZ)]!).toBeCloseTo(0.9, 6);
    expect(rec.trace.values[Math.round(500 * HZ)]!).toBeCloseTo(0.2, 6);
    expect(rec.trazos).toBe(2);
  });

  it('recorta los valores a [0, 1]', () => {
    const rec = new TraceRecorder(60);
    trazo(rec, 0, 60, (t) => (t < 30 ? -0.5 : 1.7));
    expect(Math.min(...rec.trace.values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rec.trace.values)).toBeLessThanOrEqual(1);
  });

  it('no graba nada si el dedo no se ha puesto', () => {
    const rec = new TraceRecorder(60);
    rec.move(10, 0.5, 0);
    expect(rec.coverage()).toBe(0);
    expect(rec.check()).toBe('vacia');
  });

  it('descarta puntos que no son números', () => {
    const rec = new TraceRecorder(60);
    rec.begin(NaN, 0.5, 0);
    expect(rec.trazos).toBe(0);
    expect(rec.coverage()).toBe(0);
  });
});

describe('TraceRecorder: huecos y «Listo» (SPEC-tet §8.6)', () => {
  it('un hueco en la mitad se ve y hace que la línea quede incompleta', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 200, () => 0.5);
    trazo(rec, 400, 600, () => 0.5);
    expect(rec.check()).toBe('incompleta');
    const h = rec.huecos();
    expect(h.length).toBe(1);
    expect(h[0]!.desde).toBeCloseTo(200.1, 6);
    expect(h[0]!.hasta).toBeCloseTo(399.9, 6);
  });

  it('un hueco de dos muestras se tolera', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0.2, 600, () => 0.5);
    expect(rec.coverage()).toBeLessThan(1);
    expect(rec.check()).toBe('completa');
  });

  it('un hueco de tres muestras ya no', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0.3, 600, () => 0.5);
    expect(rec.check()).toBe('incompleta');
  });

  it('sin nada dibujado está vacía', () => {
    expect(new TraceRecorder(600).check()).toBe('vacia');
  });

  it('un hueco al final también se reporta', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 500, () => 0.5);
    const h = rec.huecos();
    expect(h.length).toBe(1);
    expect(h[0]!.hasta).toBeCloseTo(600, 6);
  });
});

describe('TraceRecorder: deshacer y repetir', () => {
  it('deshacer devuelve el buffer a como estaba antes del último trazo', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, () => 0.2);
    const antes = Array.from(rec.trace.values);
    trazo(rec, 200, 300, () => 0.9);
    expect(rec.undo()).toBe(true);
    expect(Array.from(rec.trace.values)).toEqual(antes);
    expect(rec.trazos).toBe(1);
    expect(rec.raw.every((p) => p.pasada === 1)).toBe(true);
  });

  it('deshacer el primer trazo deja la dimensión en blanco', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, () => 0.5);
    expect(rec.undo()).toBe(true);
    expect(rec.coverage()).toBe(0);
    expect(rec.trazos).toBe(0);
    expect(rec.raw).toEqual([]);
    expect(rec.puedeDeshacer).toBe(false);
  });

  it('sin trazos no hace nada', () => {
    const rec = new TraceRecorder(600);
    expect(rec.puedeDeshacer).toBe(false);
    expect(rec.undo()).toBe(false);
  });

  it('guarda como mucho 20 trazos para deshacer', () => {
    const rec = new TraceRecorder(600);
    for (let k = 0; k < MAX_DESHACER + 5; k++) trazo(rec, 0, 600, () => k / 100, 2);
    let n = 0;
    while (rec.undo()) n++;
    expect(n).toBe(MAX_DESHACER);
  });

  it('repetir borra todo', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, () => 0.5);
    rec.reset();
    expect(rec.coverage()).toBe(0);
    expect(rec.trazos).toBe(0);
    expect(rec.raw).toEqual([]);
    expect(rec.puedeDeshacer).toBe(false);
  });
});

describe('TraceRecorder: el registro que se exporta (SPEC-tet §10.1)', () => {
  it('usa las columnas de siempre con el sentido de TET', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 300, (t) => t / 600);
    trazo(rec, 300, 600, (t) => t / 600);
    const r = rec.toRecord(DIM, 42.5);
    expect(r.modo).toBe('trazo');
    expect(r.duracionS).toBe(600);
    expect(r.valores.length).toBe(6001);
    expect(r.pasadas).toBe(2);
    expect(r.toques).toBe(r.trazoCrudo.length);
    expect(r.saltosVideo).toBe(0);
    expect(r.velocidad).toBe(1);
    expect(r.tiempoRespuestaS).toBe(42.5);
    expect(r.dimension).toEqual(DIM);
  });

  it('el trazo crudo lleva el número de trazo y avanza en el tiempo de la sesión', () => {
    const rec = new TraceRecorder(600);
    trazo(rec, 0, 600, (t) => t / 600);
    const r = rec.toRecord(DIM, null);
    expect(r.trazoCrudo[0]!.pasada).toBe(1);
    expect(r.trazoCrudo[0]!.t).toBe(0);
    expect(r.trazoCrudo[r.trazoCrudo.length - 1]!.t).toBeCloseTo(600, 6);
  });

  it('copia los datos: cambiar el registro no toca el grabador', () => {
    const rec = new TraceRecorder(60);
    trazo(rec, 0, 60, () => 0.5);
    const r = rec.toRecord(DIM, null);
    r.dimension.nombre = 'otra';
    r.trazoCrudo[0]!.v = 9;
    expect(DIM.nombre).toBe('Diversión');
    expect(rec.raw[0]!.v).toBeCloseTo(0.5, 12);
  });
});
