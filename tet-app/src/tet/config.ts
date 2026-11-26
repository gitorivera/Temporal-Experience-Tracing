// Configuración de TET sin DOM, para poder probarla: la sesión de ejemplo, la validación y el
// orden de las dimensiones (SPEC-tet §6). La lectura del archivo JSON de `tet-lab` llega en la
// fase 4 y usará `validateConfig` y `syncDeSesion` tal como están.
import { shuffled, type Condicion, type Dimension } from '../core/state';
import { syncFromPoints, type Sync, type SyncPoint } from '../core/sync';
import { DIMENSIONES_POR_DEFECTO } from '../core/state';
import { marcadoresValidos, type Marcador } from './axis';
import { MAX_DIMENSIONES, RESOLUCION_MIN, type Config } from './state';

/** Versión del archivo de configuración que entiende esta app (SPEC-tet §6). */
export const CONFIG_VERSION = 1;

/** Duraciones que se pueden probar con la sesión de ejemplo. */
export const DURACIONES_EJEMPLO: readonly number[] = [120, 600, 1200, 3600];

/**
 * Marcadores inventados de la sesión de ejemplo, colocados por fracción de la sesión para que
 * sirvan con cualquier duración.
 */
const MARCADORES_EJEMPLO: readonly { f: number; etiqueta: string; icono: string }[] = [
  { f: 0, etiqueta: 'Empezaste a jugar', icono: '🚩' },
  { f: 0.18, etiqueta: 'Primer combo', icono: '⭐' },
  { f: 0.35, etiqueta: 'Nivel 2', icono: '🚩' },
  { f: 0.52, etiqueta: 'Premio', icono: '🎁' },
  { f: 0.7, etiqueta: 'Nivel 3', icono: '🚩' },
  { f: 0.88, etiqueta: 'Otro premio', icono: '🎁' },
  { f: 1, etiqueta: 'Fin del juego', icono: '🏁' },
];

/** Marcadores de la sesión de ejemplo para una duración dada, con los tiempos a 0,1 s. */
export function marcadoresEjemplo(duracionS: number): Marcador[] {
  return MARCADORES_EJEMPLO.map((m) => ({
    t: Math.round(m.f * duracionS * 10) / 10,
    etiqueta: m.etiqueta,
    icono: m.icono,
  }));
}

/**
 * Sesión de ejemplo: sin archivo de configuración y sin tiempo LSL, para probar la tablet
 * (SPEC-tet §6). El JSON de salida queda marcado con `"ejemplo": true`.
 */
export function sesionEjemplo(duracionS = 600, participante = 'Ejemplo'): Config {
  return {
    participante,
    condicion: 'RM',
    sesionId: null,
    duracionS,
    marcadores: marcadoresEjemplo(duracionS),
    dimensiones: DIMENSIONES_POR_DEFECTO.map((d) => ({ ...d })),
    ordenAleatorio: true,
    practica: true,
    resolucionS: 1,
    sincronizacion: { videoS: 0, lslS: null },
    ejemplo: true,
    inicioLocal: null,
  };
}

/**
 * Paso al reloj de LSL de una sesión (SPEC-tet §10.2): dos puntos, el inicio y el fin, que dan el
 * desfase y la escala. Sin los tiempos de LSL no hay sincronización.
 */
export function syncDeSesion(inicioLslS: number | null, finLslS: number | null, duracionS: number): Sync {
  if (inicioLslS === null || !Number.isFinite(inicioLslS) || !(duracionS > 0)) return { videoS: 0, lslS: null };
  const puntos: SyncPoint[] = [{ etiqueta: 'inicio', videoS: 0, lslS: inicioLslS, origen: 'manual' }];
  if (finLslS !== null && Number.isFinite(finLslS) && finLslS > inicioLslS) {
    puntos.push({ etiqueta: 'fin', videoS: duracionS, lslS: finLslS, origen: 'manual' });
  }
  return syncFromPoints(puntos);
}

/**
 * Duración que el niño puede trazar de verdad: el múltiplo de 0,1 s que no pasa de `duracionS`
 * (decisión del investigador, 2026-11-26).
 *
 * La duración del archivo sale de `fin_lsl_s − inicio_lsl_s` y casi nunca es múltiplo de 0,1 s.
 * El buffer de 10 Hz tiene `ceil(duración · 10) + 1` muestras, así que la última caería pasado el
 * fin de la sesión y nunca se podría trazar: quedaba una fila con el valor vacío al final de cada
 * dimensión en `_10hz.csv` y la cobertura no llegaba a 1. Lo que se recorta es menos de 0,1 s y
 * **no cambia el paso al reloj de LSL**, que se arma con la duración del archivo.
 */
export function duracionTrazable(duracionS: number): number {
  if (!Number.isFinite(duracionS) || duracionS <= 0) return duracionS;
  // El épsilon evita que 143,4 · 10 = 1433,9999999999998 pierda una muestra.
  return Math.floor(duracionS * 10 + 1e-9) / 10;
}

/** Orden en que el niño responderá las dimensiones. */
export function dimensionOrder(cfg: Config, rand: () => number = Math.random): Dimension[] {
  return cfg.ordenAleatorio ? shuffled(cfg.dimensiones, rand) : cfg.dimensiones.slice();
}

export type ValidationResult = { ok: true; config: Config } | { ok: false; errors: string[] };

const vacio = (s: string) => s.trim() === '';

/**
 * Comprueba la configuración (SPEC-tet §6). Si algo está mal, la app no deja comenzar y el mensaje
 * dice qué campo falla. Si está bien, devuelve la configuración con los textos sin espacios
 * sobrantes y los marcadores ordenados.
 */
export function validateConfig(cfg: Config): ValidationResult {
  const errors: string[] = [];

  if (vacio(cfg.participante)) errors.push('Falta el código del participante (participante).');
  if (!Number.isFinite(cfg.duracionS) || !(cfg.duracionS > 0)) {
    errors.push('La duración de la sesión (sesion.duracion_s) debe ser un número mayor que 0.');
  }
  if (!Number.isFinite(cfg.resolucionS) || cfg.resolucionS < RESOLUCION_MIN) {
    errors.push(`La resolución (resolucion_s) debe ser de al menos ${String(RESOLUCION_MIN).replace('.', ',')} s.`);
  }

  const dims = cfg.dimensiones.map((d) => ({
    nombre: d.nombre.trim(),
    pregunta: d.pregunta.trim(),
    etiquetaInferior: d.etiquetaInferior.trim(),
    etiquetaSuperior: d.etiquetaSuperior.trim(),
  }));
  if (dims.length === 0) errors.push('Hace falta al menos una dimensión (dimensiones).');
  if (dims.length > MAX_DIMENSIONES) errors.push(`No puede haber más de ${MAX_DIMENSIONES} dimensiones (dimensiones).`);
  dims.forEach((d, i) => {
    const faltan = (['nombre', 'pregunta', 'etiquetaInferior', 'etiquetaSuperior'] as const).filter((k) => vacio(d[k]));
    if (faltan.length > 0) errors.push(`La dimensión ${i + 1} tiene campos vacíos: ${faltan.join(', ')}.`);
  });
  const nombres = dims.map((d) => d.nombre.toLocaleLowerCase('es'));
  const repetido = nombres.find((n, i) => n !== '' && nombres.indexOf(n) !== i);
  if (repetido !== undefined) errors.push(`Dos dimensiones se llaman igual: «${repetido}».`);

  if (cfg.duracionS > 0) {
    const fuera = cfg.marcadores.filter((m) => !Number.isFinite(m.t) || m.t < 0 || m.t > cfg.duracionS);
    if (fuera.length > 0) {
      errors.push(
        `${fuera.length} ${fuera.length === 1 ? 'marcador cae' : 'marcadores caen'} fuera de la sesión ` +
          `(marcadores: 0 a ${cfg.duracionS} s).`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    config: {
      ...cfg,
      participante: cfg.participante.trim(),
      dimensiones: dims,
      marcadores: marcadoresValidos(cfg.marcadores, cfg.duracionS).map((m) => ({
        ...m,
        etiqueta: m.etiqueta.trim(),
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// Lectura del archivo de configuración de `tet-lab` (SPEC-tet §6)
// ---------------------------------------------------------------------------

const CONDICIONES: readonly Condicion[] = ['RM', 'Tablet'];

function esObjeto(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function texto(x: unknown): string {
  return typeof x === 'string' ? x : '';
}

function numero(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

/** Número que puede faltar o venir en null: `null` si no viene, `undefined` si viene mal. */
function numeroOpcional(x: unknown): number | null | undefined {
  if (x === undefined || x === null) return null;
  return numero(x) ?? undefined;
}

/**
 * Lee el JSON que escribe `tet-lab` (SPEC-tet §6). Primero comprueba la forma del archivo (que
 * sea de TET, de una versión que la app entienda y con los campos del tipo que toca) y después
 * las reglas de contenido, con `validateConfig`. Los mensajes nombran el campo del archivo.
 */
export function parseConfig(raw: unknown): ValidationResult {
  if (!esObjeto(raw)) return { ok: false, errors: ['El archivo no tiene un objeto JSON adentro.'] };

  // El JSON de resultados de una sesión se parece lo bastante como para confundirlos.
  if (raw.version_app !== undefined || raw.sincronizacion !== undefined) {
    return {
      ok: false,
      errors: ['Este archivo es el JSON de resultados de una sesión, no la configuración que escribe tet-lab.'],
    };
  }
  const app = texto(raw.app);
  if (app !== 'tet') {
    return {
      ok: false,
      errors: [
        app === ''
          ? 'Falta «app»: este archivo no parece una configuración de TET.'
          : `«app» dice «${app}»: esta configuración no es de TET (debe decir «tet»).`,
      ],
    };
  }

  const errors: string[] = [];
  const version = numero(raw.version);
  if (version === null) errors.push('Falta «version» o no es un número.');
  else if (version > CONFIG_VERSION) {
    errors.push(
      `El archivo es de la versión ${version} y esta app entiende hasta la ${CONFIG_VERSION}: hay que actualizar la app.`,
    );
  }

  const participante = texto(raw.participante);
  if (participante.trim() === '') errors.push('Falta «participante».');

  const condicion = texto(raw.condicion) as Condicion;
  if (!CONDICIONES.includes(condicion)) errors.push('«condicion» debe decir «RM» o «Tablet».');

  const sesion = esObjeto(raw.sesion) ? raw.sesion : null;
  if (!sesion) errors.push('Falta el bloque «sesion».');
  const duracionS = sesion ? numero(sesion.duracion_s) : null;
  if (sesion && duracionS === null) errors.push('«sesion.duracion_s» debe ser un número de segundos.');
  const inicioLslS = sesion ? numeroOpcional(sesion.inicio_lsl_s) : null;
  if (inicioLslS === undefined) errors.push('«sesion.inicio_lsl_s» debe ser un número (o faltar, y entonces no hay tiempo de LSL).');
  const finLslS = sesion ? numeroOpcional(sesion.fin_lsl_s) : null;
  if (finLslS === undefined) errors.push('«sesion.fin_lsl_s» debe ser un número (o faltar).');

  const marcadores: Marcador[] = [];
  if (raw.marcadores !== undefined && !Array.isArray(raw.marcadores)) {
    errors.push('«marcadores» debe ser una lista.');
  } else if (Array.isArray(raw.marcadores)) {
    raw.marcadores.forEach((m, i) => {
      if (!esObjeto(m)) {
        errors.push(`El marcador ${i + 1} no es un objeto.`);
        return;
      }
      const t = numero(m.t);
      if (t === null) {
        errors.push(`El marcador ${i + 1} no tiene un «t» numérico (segundos desde el inicio de la sesión).`);
        return;
      }
      const icono = texto(m.icono);
      marcadores.push({ t, etiqueta: texto(m.etiqueta), ...(icono === '' ? {} : { icono }) });
    });
  }

  const dimensiones: Dimension[] = [];
  if (!Array.isArray(raw.dimensiones)) {
    errors.push('«dimensiones» debe ser una lista con al menos una dimensión.');
  } else {
    raw.dimensiones.forEach((d, i) => {
      if (!esObjeto(d)) {
        errors.push(`La dimensión ${i + 1} no es un objeto.`);
        return;
      }
      dimensiones.push({
        nombre: texto(d.nombre),
        pregunta: texto(d.pregunta),
        etiquetaInferior: texto(d.etiquetaInferior),
        etiquetaSuperior: texto(d.etiquetaSuperior),
      });
    });
  }

  if (raw.orden_aleatorio !== undefined && typeof raw.orden_aleatorio !== 'boolean') {
    errors.push('«orden_aleatorio» debe ser true o false.');
  }
  if (raw.practica !== undefined && typeof raw.practica !== 'boolean') {
    errors.push('«practica» debe ser true o false.');
  }
  const resolucionS = raw.resolucion_s === undefined ? 1 : numero(raw.resolucion_s);
  if (resolucionS === null) errors.push('«resolucion_s» debe ser un número de segundos.');

  // Con la forma mal, las reglas de contenido solo repetirían el mismo problema.
  if (errors.length > 0) return { ok: false, errors };

  // El eje y el buffer de 10 Hz van hasta el múltiplo de 0,1 s; el paso al reloj de LSL se arma
  // con la duración del archivo, así que los tiempos de LSL no se mueven.
  const trazable = duracionTrazable(duracionS!);
  const alFinal = (t: number) => (t > trazable && t <= duracionS! + 1e-9 ? trazable : t);

  const cfg: Config = {
    participante,
    condicion,
    sesionId: sesion && texto(sesion.id) !== '' ? texto(sesion.id) : null,
    duracionS: trazable,
    marcadores: marcadores.map((m) => (Number.isFinite(m.t) ? { ...m, t: alFinal(m.t) } : m)),
    dimensiones,
    ordenAleatorio: raw.orden_aleatorio === undefined ? true : (raw.orden_aleatorio as boolean),
    practica: raw.practica === undefined ? true : (raw.practica as boolean),
    resolucionS: resolucionS!,
    sincronizacion: syncDeSesion(inicioLslS ?? null, finLslS ?? null, duracionS!),
    ejemplo: false,
    inicioLocal: sesion && texto(sesion.inicio_local) !== '' ? texto(sesion.inicio_local) : null,
  };
  return validateConfig(cfg);
}

/** Lee el texto de un archivo elegido con el selector y lo interpreta (SPEC-tet §6). */
export function parseConfigText(texto: string): ValidationResult {
  let raw: unknown;
  try {
    // Si tet-lab escribió el archivo con BOM, JSON.parse no lo admite.
    raw = JSON.parse(texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto);
  } catch (err) {
    const porque = err instanceof Error ? ` (${err.message})` : '';
    return { ok: false, errors: [`El archivo no es un JSON válido${porque}.`] };
  }
  return parseConfig(raw);
}
