// Lectura del archivo de configuración que escribe tet-lab (SPEC-tet §6).
import { describe, expect, it } from 'vitest';
import { parseConfig, parseConfigText } from '../src/tet/config';
import { videoToLsl } from '../src/core/sync';

/** El archivo del SPEC-tet §6, para ir rompiéndolo campo por campo. */
function archivo(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    app: 'tet',
    participante: 'P01',
    condicion: 'RM',
    sesion: {
      id: 'sub-001_ses-001_run-001',
      inicio_lsl_s: 1532.4,
      fin_lsl_s: 2732.4,
      duracion_s: 1200.0,
      inicio_local: '2026-11-24T15:04:46.123-05:00',
    },
    marcadores: [
      { t: 0.0, etiqueta: 'Empezaste a jugar', icono: '🚩' },
      { t: 420.5, etiqueta: 'Nivel 2', icono: '🚩' },
      { t: 931.2, etiqueta: 'Premio', icono: '🎁' },
    ],
    dimensiones: [
      { nombre: 'Diversión', pregunta: '¿Cuánto te estabas divirtiendo?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
    ],
    orden_aleatorio: true,
    practica: true,
    resolucion_s: 5,
    ...extra,
  };
}

const errores = (raw: unknown): string => {
  const v = parseConfig(raw);
  expect(v.ok).toBe(false);
  return v.ok ? '' : v.errors.join(' | ');
};

describe('archivo de configuración bien formado', () => {
  it('se lee entero', () => {
    const v = parseConfig(archivo());
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const c = v.config;
    expect(c.participante).toBe('P01');
    expect(c.condicion).toBe('RM');
    expect(c.sesionId).toBe('sub-001_ses-001_run-001');
    expect(c.duracionS).toBe(1200);
    expect(c.marcadores).toHaveLength(3);
    expect(c.marcadores[0]).toEqual({ t: 0, etiqueta: 'Empezaste a jugar', icono: '🚩' });
    expect(c.dimensiones).toHaveLength(1);
    expect(c.ordenAleatorio).toBe(true);
    expect(c.practica).toBe(true);
    expect(c.resolucionS).toBe(5);
    expect(c.ejemplo).toBe(false);
    expect(c.inicioLocal).toBe('2026-11-24T15:04:46.123-05:00');
  });

  it('el paso al reloj de LSL sale del inicio y el fin de la grabación', () => {
    const v = parseConfig(archivo());
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(videoToLsl(0, v.config.sincronizacion)!).toBeCloseTo(1532.4, 6);
    expect(videoToLsl(1200, v.config.sincronizacion)!).toBeCloseTo(2732.4, 6);
  });

  it('con la duración corregida a mano, la escala deja de ser 1', () => {
    // La grabación duró 1200 s de LSL, pero el investigador dijo que la sesión duró 600.
    const v = parseConfig(
      archivo({ sesion: { inicio_lsl_s: 1532.4, fin_lsl_s: 2732.4, duracion_s: 600 }, marcadores: [{ t: 0, etiqueta: 'Inicio' }] }),
    );
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(videoToLsl(600, v.config.sincronizacion)!).toBeCloseTo(2732.4, 6);
    expect(videoToLsl(300, v.config.sincronizacion)!).toBeCloseTo(2132.4, 6);
  });

  it('sin tiempos de LSL se puede comenzar, pero la columna queda vacía', () => {
    const v = parseConfig(archivo({ sesion: { duracion_s: 600 }, marcadores: [{ t: 0, etiqueta: 'Inicio' }] }));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.config.sincronizacion.lslS).toBeNull();
    expect(v.config.sesionId).toBeNull();
  });

  it('los campos opcionales toman su valor por defecto', () => {
    const base = archivo();
    delete base.marcadores;
    delete base.orden_aleatorio;
    delete base.practica;
    delete base.resolucion_s;
    const v = parseConfig(base);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.config.marcadores).toEqual([]);
    expect(v.config.ordenAleatorio).toBe(true);
    expect(v.config.practica).toBe(true);
    expect(v.config.resolucionS).toBe(1);
  });

  it('los marcadores quedan en orden y sin ícono si no lo traen', () => {
    const v = parseConfig(
      archivo({ marcadores: [{ t: 500, etiqueta: 'Después' }, { t: 100, etiqueta: 'Antes', icono: '⭐' }] }),
    );
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.config.marcadores.map((m) => m.t)).toEqual([100, 500]);
    expect(v.config.marcadores[1]!.icono).toBeUndefined();
  });
});

describe('archivos que no sirven (SPEC-tet §6 y §13)', () => {
  it('el JSON de resultados de una sesión', () => {
    expect(errores({ version_app: '1.0.0', participante: 'P01', dimensiones: [] })).toMatch(/resultados/);
  });

  it('un archivo que no es de TET', () => {
    expect(errores({ version: 1, participante: 'P01' })).toMatch(/Falta «app»/);
    expect(errores(archivo({ app: 'kid' }))).toMatch(/no es de TET/);
  });

  it('una versión más nueva que la de la app', () => {
    expect(errores(archivo({ version: 2 }))).toMatch(/versión 2/);
    expect(errores(archivo({ version: 'uno' }))).toMatch(/Falta «version»/);
  });

  it('sin participante o con una condición rara', () => {
    expect(errores(archivo({ participante: '' }))).toMatch(/participante/);
    expect(errores(archivo({ condicion: 'Quest' }))).toMatch(/condicion/);
  });

  it('sin el bloque sesion o sin duración', () => {
    const sinSesion = archivo();
    delete sinSesion.sesion;
    expect(errores(sinSesion)).toMatch(/Falta el bloque «sesion»/);
    expect(errores(archivo({ sesion: { duracion_s: 0 } }))).toMatch(/mayor que 0/);
    expect(errores(archivo({ sesion: { duracion_s: 'mil' } }))).toMatch(/duracion_s/);
    expect(errores(archivo({ sesion: { duracion_s: 600, inicio_lsl_s: 'mil' } }))).toMatch(/inicio_lsl_s/);
  });

  it('con más de 6 dimensiones, repetidas o a medio llenar', () => {
    const dim = (n: string) => ({ nombre: n, pregunta: '¿?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Mucho' });
    expect(errores(archivo({ dimensiones: Array.from({ length: 7 }, (_, i) => dim(`D${i}`)) }))).toMatch(/más de 6/);
    expect(errores(archivo({ dimensiones: [dim('Diversión'), dim('diversión')] }))).toMatch(/se llaman igual/);
    expect(errores(archivo({ dimensiones: [{ nombre: 'Diversión' }] }))).toMatch(/campos vacíos/);
    expect(errores(archivo({ dimensiones: [] }))).toMatch(/al menos una dimensión/);
    expect(errores(archivo({ dimensiones: 'Diversión' }))).toMatch(/dimensiones/);
  });

  it('con un marcador fuera de la sesión o sin tiempo', () => {
    expect(errores(archivo({ marcadores: [{ t: 1300, etiqueta: 'Tarde' }] }))).toMatch(/fuera de la sesión/);
    expect(errores(archivo({ marcadores: [{ etiqueta: 'Sin t' }] }))).toMatch(/marcador 1/);
    expect(errores(archivo({ marcadores: { t: 0 } }))).toMatch(/lista/);
  });

  it('con una resolución imposible', () => {
    expect(errores(archivo({ resolucion_s: 0 }))).toMatch(/resoluci/i);
    expect(errores(archivo({ resolucion_s: 'cinco' }))).toMatch(/resolucion_s/);
  });
});

describe('lectura del texto del archivo', () => {
  it('lee el JSON tal cual', () => {
    const v = parseConfigText(JSON.stringify(archivo()));
    expect(v.ok).toBe(true);
  });

  it('recorta la duración al múltiplo de 0,1 s sin mover los tiempos de LSL', () => {
    // La que deja LabRecorder: 143,424 s. La última muestra del buffer caería en 143,5 s.
    const v = parseConfig(
      archivo({
        sesion: { inicio_lsl_s: 10337.419, fin_lsl_s: 10480.843, duracion_s: 143.424 },
        marcadores: [
          { t: 0, etiqueta: 'Empezaste a jugar' },
          { t: 70.5, etiqueta: 'Nivel 2' },
          // Cae en el pedacito que se recorta: se corre al final, no es un error.
          { t: 143.42, etiqueta: 'Fin del juego' },
        ],
      }),
    );
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.config.duracionS).toBe(143.4);
    expect(v.config.marcadores.map((m) => m.t)).toEqual([0, 70.5, 143.4]);
    // El paso al reloj de LSL sigue siendo el del archivo: 1 s de sesión, 1 s de LSL.
    expect(videoToLsl(0, v.config.sincronizacion)!).toBeCloseTo(10337.419, 6);
    expect(videoToLsl(143.4, v.config.sincronizacion)!).toBeCloseTo(10480.819, 6);
  });

  it('una duración que ya es múltiplo de 0,1 s no se toca', () => {
    for (const duracion_s of [1200, 143.4, 0.5]) {
      const v = parseConfig(archivo({ sesion: { duracion_s }, marcadores: [{ t: 0, etiqueta: 'Inicio' }] }));
      expect(v.ok).toBe(true);
      if (v.ok) expect(v.config.duracionS).toBe(duracion_s);
    }
  });

  it('un marcador de verdad fuera de la sesión sigue siendo un error', () => {
    expect(
      errores(archivo({ sesion: { duracion_s: 143.424 }, marcadores: [{ t: 150, etiqueta: 'Tarde' }] })),
    ).toMatch(/fuera de la sesión/);
  });

  it('admite un archivo escrito con BOM', () => {
    const v = parseConfigText(`﻿${JSON.stringify(archivo())}`);
    expect(v.ok).toBe(true);
  });

  it('avisa cuando el texto no es JSON', () => {
    const v = parseConfigText('{ esto no es json');
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors[0]).toMatch(/no es un JSON válido/);
  });

  it('avisa cuando el JSON no es un objeto', () => {
    const v = parseConfigText('[1, 2, 3]');
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors[0]).toMatch(/objeto JSON/);
  });
});
