import { describe, expect, it } from 'vitest';
import {
  dimensionOrder,
  DURACIONES_EJEMPLO,
  marcadoresEjemplo,
  sesionEjemplo,
  syncDeSesion,
  validateConfig,
} from '../src/tet/config';
import { MAX_DIMENSIONES, type Config } from '../src/tet/state';
import { videoToLsl } from '../src/core/sync';

const dim = (nombre: string) => ({
  nombre,
  pregunta: `¿${nombre}?`,
  etiquetaInferior: 'Nada',
  etiquetaSuperior: 'Muchísimo',
});

describe('sesión de ejemplo (SPEC-tet §6)', () => {
  it('trae las 4 dimensiones de siempre, sin tiempo LSL y marcada como ejemplo', () => {
    const cfg = sesionEjemplo();
    expect(cfg.dimensiones).toHaveLength(4);
    expect(cfg.dimensiones[0]!.nombre).toBe('Diversión');
    expect(cfg.ejemplo).toBe(true);
    expect(cfg.sincronizacion.lslS).toBeNull();
    expect(cfg.sesionId).toBeNull();
    expect(validateConfig(cfg).ok).toBe(true);
  });

  it('vale para cualquier duración ofrecida: los marcadores caen dentro de la sesión', () => {
    for (const d of DURACIONES_EJEMPLO) {
      const cfg = sesionEjemplo(d);
      expect(cfg.duracionS).toBe(d);
      const ms = cfg.marcadores;
      expect(ms[0]!.t).toBe(0);
      expect(ms[ms.length - 1]!.t).toBe(d);
      for (const m of ms) expect(m.t).toBeGreaterThanOrEqual(0);
      for (const m of ms) expect(m.t).toBeLessThanOrEqual(d);
      expect(validateConfig(cfg).ok).toBe(true);
    }
  });

  it('los marcadores van en orden y con los tiempos a una décima', () => {
    const ms = marcadoresEjemplo(1234);
    for (let i = 1; i < ms.length; i++) expect(ms[i]!.t).toBeGreaterThan(ms[i - 1]!.t);
    for (const m of ms) expect(Math.round(m.t * 10)).toBeCloseTo(m.t * 10, 10);
  });
});

describe('validación de la configuración (SPEC-tet §6)', () => {
  const base = (extra: Partial<Config> = {}): Config => ({ ...sesionEjemplo(600, 'P01'), ...extra });

  it('acepta una configuración completa y limpia los textos', () => {
    const v = validateConfig(base({ participante: '  P01  ', dimensiones: [dim(' Diversión ')] }));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.config.participante).toBe('P01');
    expect(v.config.dimensiones[0]!.nombre).toBe('Diversión');
  });

  it('exige el código del participante', () => {
    const v = validateConfig(base({ participante: '   ' }));
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors.join(' ')).toMatch(/participante/);
  });

  it('exige una duración mayor que 0', () => {
    for (const d of [0, -10, NaN, Infinity]) {
      const v = validateConfig(base({ duracionS: d }));
      expect(v.ok).toBe(false);
      if (v.ok) continue;
      expect(v.errors.join(' ')).toMatch(/duracion_s/);
    }
  });

  it('exige entre 1 y 6 dimensiones', () => {
    const vacia = validateConfig(base({ dimensiones: [] }));
    expect(vacia.ok).toBe(false);
    const muchas = validateConfig(base({ dimensiones: Array.from({ length: MAX_DIMENSIONES + 1 }, (_, i) => dim(`D${i}`)) }));
    expect(muchas.ok).toBe(false);
    if (muchas.ok) return;
    expect(muchas.errors.join(' ')).toMatch(/más de 6/);
    const seis = validateConfig(base({ dimensiones: Array.from({ length: MAX_DIMENSIONES }, (_, i) => dim(`D${i}`)) }));
    expect(seis.ok).toBe(true);
  });

  it('no admite dos dimensiones con el mismo nombre', () => {
    const v = validateConfig(base({ dimensiones: [dim('Diversión'), dim('diversión')] }));
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors.join(' ')).toMatch(/se llaman igual/);
  });

  it('no admite dimensiones a medio llenar', () => {
    const v = validateConfig(base({ dimensiones: [{ ...dim('Diversión'), pregunta: '  ' }] }));
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors.join(' ')).toMatch(/pregunta/);
  });

  it('rechaza los marcadores fuera de la sesión y ordena los que quedan', () => {
    const fuera = validateConfig(base({ marcadores: [{ t: 700, etiqueta: 'Tarde' }] }));
    expect(fuera.ok).toBe(false);
    if (fuera.ok) return;
    expect(fuera.errors.join(' ')).toMatch(/marcador/);

    const ok = validateConfig(
      base({ marcadores: [{ t: 300, etiqueta: ' Medio ' }, { t: 0, etiqueta: 'Inicio' }] }),
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.config.marcadores.map((m) => m.t)).toEqual([0, 300]);
    expect(ok.config.marcadores[1]!.etiqueta).toBe('Medio');
  });

  it('exige una resolución de al menos 0,1 s', () => {
    expect(validateConfig(base({ resolucionS: 0.05 })).ok).toBe(false);
    expect(validateConfig(base({ resolucionS: 0.1 })).ok).toBe(true);
  });
});

describe('orden de las dimensiones', () => {
  it('respeta el del archivo cuando no es aleatorio', () => {
    const cfg = sesionEjemplo();
    cfg.ordenAleatorio = false;
    expect(dimensionOrder(cfg).map((d) => d.nombre)).toEqual(cfg.dimensiones.map((d) => d.nombre));
  });

  it('con orden aleatorio devuelve las mismas dimensiones, sin perder ninguna', () => {
    const cfg = sesionEjemplo();
    // rand fijo: Fisher–Yates siempre elige el primero de los que quedan.
    const orden = dimensionOrder(cfg, () => 0);
    expect(orden).toHaveLength(cfg.dimensiones.length);
    expect(new Set(orden.map((d) => d.nombre))).toEqual(new Set(cfg.dimensiones.map((d) => d.nombre)));
  });
});

describe('paso al reloj de LSL (SPEC-tet §10.2)', () => {
  it('con el inicio y el fin de la grabación, los extremos coinciden al milisegundo', () => {
    const sync = syncDeSesion(1532.4, 2732.4, 1200);
    expect(videoToLsl(0, sync)!).toBeCloseTo(1532.4, 6);
    expect(videoToLsl(1200, sync)!).toBeCloseTo(2732.4, 6);
    // Duración sin corregir: la escala vale exactamente 1.
    expect(videoToLsl(600, sync)! - 1532.4).toBeCloseTo(600, 6);
  });

  it('con la duración corregida a mano, la escala deja de ser 1', () => {
    const sync = syncDeSesion(1000, 2200, 600);
    expect(videoToLsl(0, sync)!).toBeCloseTo(1000, 6);
    expect(videoToLsl(600, sync)!).toBeCloseTo(2200, 6);
    expect(videoToLsl(300, sync)!).toBeCloseTo(1600, 6);
  });

  it('sin tiempos de LSL no hay sincronización', () => {
    expect(syncDeSesion(null, null, 600).lslS).toBeNull();
    expect(videoToLsl(10, syncDeSesion(null, 2200, 600))).toBeNull();
  });

  it('con solo el inicio queda un desfase', () => {
    const sync = syncDeSesion(500, null, 600);
    expect(videoToLsl(0, sync)!).toBeCloseTo(500, 6);
    expect(videoToLsl(60, sync)!).toBeCloseTo(560, 6);
  });
});
