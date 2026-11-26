import { describe, expect, it } from 'vitest';
import { sesionEjemplo, syncDeSesion } from '../src/tet/config';
import { buildSession, marcadoresAEventos } from '../src/tet/session';
import { TraceRecorder } from '../src/tet/trace/recorder';
import { build10HzCsv, buildJson, buildVentanasCsv, fileBase } from '../src/core/export';
import type { Config } from '../src/tet/state';

/** Una dimensión trazada de principio a fin, en diagonal. */
function trazada(duracionS: number, nombre = 'Diversión') {
  const rec = new TraceRecorder(duracionS);
  rec.begin(0, 0, 0);
  rec.move(duracionS, 1, 1000);
  rec.end();
  return rec.toRecord(
    { nombre, pregunta: `¿${nombre}?`, etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
    12.5,
  );
}

function sesionReal(): Config {
  return {
    ...sesionEjemplo(1200, 'P01'),
    sesionId: 'sub-001_ses-001_run-001',
    ejemplo: false,
    sincronizacion: syncDeSesion(1532.4, 2732.4, 1200),
  };
}

describe('sesión de TET (SPEC-tet §10.1)', () => {
  it('va en modo trazo, sin video, con la ventana en toda la sesión', () => {
    const config = sesionReal();
    const s = buildSession({ config, inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [trazada(1200)] });
    expect(s.modo).toBe('trazo');
    expect(s.velocidad).toBe(1);
    expect(s.grabacion).toBeNull();
    expect(s.ventana).toEqual({ inicioS: 0, finS: 1200 });
    expect(s.app).toBe('tet');
    expect(s.ejemplo).toBe(false);
    expect(s.dimensiones[0]!.saltosVideo).toBe(0);
    // El nombre base es el de siempre, para que los scripts no cambien.
    expect(fileBase(s)).toBe('TET_P01_RM_2026-11-24-15-04');
  });

  it('los marcadores del eje se exportan como eventos', () => {
    const config = sesionReal();
    const s = buildSession({ config, inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [] });
    expect(s.eventos).toHaveLength(config.marcadores.length);
    expect(s.eventos[0]).toEqual({ t: 0, label: 'Empezaste a jugar', icon: '🚩' });
    expect(marcadoresAEventos([{ t: 5, etiqueta: 'Sin ícono' }])[0]).toEqual({ t: 5, label: 'Sin ícono', icon: '' });
  });

  it('el JSON lleva las claves app y ejemplo', () => {
    const config = sesionReal();
    const real = JSON.parse(
      buildJson(buildSession({ config, inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [trazada(1200)] })),
    ) as Record<string, unknown>;
    expect(real.app).toBe('tet');
    expect(real.ejemplo).toBe(false);
    expect(real.grabacion).toBeNull();
    expect(real.ventana).toEqual({ inicio_s: 0, fin_s: 1200 });

    const ejemplo = JSON.parse(
      buildJson(
        buildSession({ config: sesionEjemplo(600, 'Ejemplo'), inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [trazada(600)] }),
      ),
    ) as Record<string, unknown>;
    expect(ejemplo.ejemplo).toBe(true);
  });

  it('el JSON no lleva BOM', () => {
    const texto = buildJson(
      buildSession({ config: sesionReal(), inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [] }),
    );
    expect(texto.codePointAt(0)).not.toBe(0xfeff);
  });

  it('el tiempo LSL del primer y del último punto coinciden con la grabación', () => {
    const config = sesionReal();
    const s = buildSession({ config, inicio: '2026-11-24T15:04:46.123-05:00', practica: null, dimensiones: [trazada(1200)] });
    const filas = build10HzCsv(s).trimEnd().split('\r\n');
    const primera = filas[1]!.split(',');
    const ultima = filas[filas.length - 1]!.split(',');
    // participante,condicion,modo,dimension,orden,tiempo_video_s,tiempo_lsl_s,valor
    expect(primera[5]).toBe('0.000');
    expect(Number(primera[6])).toBeCloseTo(1532.4, 3);
    expect(ultima[5]).toBe('1200.000');
    expect(Number(ultima[6])).toBeCloseTo(2732.4, 3);
  });

  it('sin tiempo de LSL (sesión de ejemplo) la columna queda vacía', () => {
    const s = buildSession({
      config: sesionEjemplo(600, 'Ejemplo'),
      inicio: '2026-11-24T15:04:46.123-05:00',
      practica: null,
      dimensiones: [trazada(600)],
    });
    const filas = buildVentanasCsv(s).trimEnd().split('\r\n');
    expect(filas[1]!.split(',')[6]).toBe('');
  });

  it('la práctica se exporta con orden 0 y su propia correlación', () => {
    const practica = { ...trazada(600, 'Práctica'), correlacion: 0.42 };
    const s = buildSession({
      config: sesionReal(),
      inicio: '2026-11-24T15:04:46.123-05:00',
      practica,
      dimensiones: [trazada(1200)],
    });
    const data = JSON.parse(buildJson(s)) as { practica: { orden: number; correlacion_con_velocidad: number } };
    expect(data.practica.orden).toBe(0);
    expect(data.practica.correlacion_con_velocidad).toBeCloseTo(0.42, 4);
    // Las filas de la práctica no llevan tiempo LSL: ocurre fuera del juego.
    const practicaFila = build10HzCsv(s)
      .split('\r\n')
      .find((r) => r.includes(',Práctica,0,'));
    expect(practicaFila!.split(',')[6]).toBe('');
  });
});
