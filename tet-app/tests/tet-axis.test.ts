import { describe, expect, it } from 'vitest';
import { labelVisible, marcadoresValidos, SUBMARCAS, tickLabel, tickStep, ticks, type Marcador } from '../src/tet/axis';
import { xFromTime } from '../src/core/canvas';

/** Cuántas marcas rotuladas deja un paso para esa duración. */
const rotuladas = (duration: number) => ticks(duration).filter((m) => m.etiqueta !== null).length;

describe('axis: paso de la escala (SPEC-tet §8.2)', () => {
  it('deja entre 6 y 12 marcas rotuladas en las duraciones de verdad', () => {
    for (const minutos of [2, 3, 5, 8, 10, 12, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 120]) {
      const n = rotuladas(minutos * 60);
      expect(n, `${minutos} min dio ${n} marcas`).toBeGreaterThanOrEqual(6);
      expect(n, `${minutos} min dio ${n} marcas`).toBeLessThanOrEqual(12);
    }
  });

  it('elige los pasos esperados', () => {
    expect(tickStep(120)).toBe(15);
    expect(tickStep(600)).toBe(60);
    expect(tickStep(1200)).toBe(120);
    expect(tickStep(3600)).toBe(600);
    expect(tickStep(7200)).toBe(900);
  });

  it('una sesión muy corta no se queda sin marcas', () => {
    expect(tickStep(30)).toBe(10);
    expect(rotuladas(30)).toBe(4);
  });

  it('no devuelve marcas sin duración', () => {
    expect(ticks(0)).toEqual([]);
    expect(ticks(-5)).toEqual([]);
  });
});

describe('axis: marcas y etiquetas', () => {
  it('pone una marca pequeña entre cada par de rotuladas', () => {
    const t = ticks(1200);
    expect(t[0]!.etiqueta).toBe('0 min');
    expect(t[1]!.etiqueta).toBeNull();
    expect(t[SUBMARCAS]!.etiqueta).toBe('2');
    expect(t[SUBMARCAS]!.t).toBeCloseTo(120, 9);
  });

  it('ninguna marca se pasa de la duración', () => {
    for (const d of [95, 600, 3600]) {
      for (const m of ticks(d)) expect(m.t).toBeLessThanOrEqual(d + 1e-9);
    }
  });

  it('la unidad va solo en la primera etiqueta', () => {
    expect(tickLabel(0, 300, true)).toBe('0 min');
    expect(tickLabel(300, 300, false)).toBe('5');
  });

  it('con pasos de menos de un minuto usa m:ss', () => {
    expect(tickLabel(90, 30, false)).toBe('1:30');
  });
});

describe('axis: marcadores', () => {
  const m = (t: number, etiqueta = 'x'): Marcador => ({ t, etiqueta });

  it('oculta la etiqueta de los marcadores que quedan muy juntos', () => {
    const ms = [m(0), m(600), m(610), m(1200)];
    // 1200 s en 1000 px: 10 s son menos de 10 px, así que el tercero se queda sin etiqueta.
    expect(labelVisible(ms, 1200, 1000)).toEqual([true, true, false, true]);
  });

  it('mide la distancia contra el último rotulado, no contra el vecino', () => {
    const ms = [m(0), m(10), m(20), m(30)];
    const v = labelVisible(ms, 1200, 1000);
    expect(v).toEqual([true, false, false, false]);
    // Comprobación de la geometría que usa: los cuatro caben en menos de 40 px.
    expect(xFromTime(30, 1200, 1000) - xFromTime(0, 1200, 1000)).toBeLessThan(40);
  });

  it('con los anchos medidos, oculta la etiqueta que se montaría sobre la anterior', () => {
    const ms = [m(0, 'Empezaste'), m(120, 'Nivel 2'), m(1200, 'Fin')];
    // En 1000 px (960 de eje), 120 s son 96 px: con etiquetas de 110 px la segunda se montaría.
    expect(labelVisible(ms, 1200, 1000, 40, [110, 110, 110])).toEqual([true, false, true]);
    // Con etiquetas de 80 px sí caben las tres.
    expect(labelVisible(ms, 1200, 1000, 40, [80, 80, 80])).toEqual([true, true, true]);
  });

  it('sin anchos se comporta como antes', () => {
    const ms = [m(0), m(600), m(1200)];
    expect(labelVisible(ms, 1200, 1000)).toEqual([true, true, true]);
  });

  it('descarta los marcadores fuera de la sesión y los ordena', () => {
    const ms = [m(500, 'b'), m(-1, 'antes'), m(0, 'a'), m(1300, 'después'), m(1200, 'c')];
    expect(marcadoresValidos(ms, 1200).map((x) => x.etiqueta)).toEqual(['a', 'b', 'c']);
  });

  it('no toca la lista que recibe', () => {
    const ms = [m(500, 'b'), m(0, 'a')];
    marcadoresValidos(ms, 1200);
    expect(ms.map((x) => x.etiqueta)).toEqual(['b', 'a']);
  });
});
