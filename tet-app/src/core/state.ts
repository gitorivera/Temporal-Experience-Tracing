// Modelo de datos común a las dos apps: dimensiones, resultado de cada dimensión y sesión
// completa, que es lo que se exporta y se guarda (SPEC §6 y §8.3).
import type { Sync, VideoEvent } from './events';

export type Condicion = 'RM' | 'Tablet';
export type ModoRespuesta = 'trazo' | 'deslizador' | 'botones';
export type Velocidad = 1 | 1.5 | 2;

export interface Dimension {
  nombre: string;
  pregunta: string;
  etiquetaInferior: string;
  etiquetaSuperior: string;
}

/**
 * Tramo del video, en segundos del video, que se reproduce y se traza (SPEC §16.8). Solo TET-Kid
 * la calcula (`kid/data/window.ts`); está aquí porque `SessionData` la guarda y la exportación la
 * escribe.
 */
export interface Ventana {
  inicioS: number;
  finS: number;
}

/** Cambio de valor registrado durante una pasada (trazo crudo). */
export interface RawPoint {
  pasada: number;
  /** Tiempo del video (s). */
  t: number;
  v: number;
  /** Milisegundos desde el inicio de la sesión. */
  ms: number;
}

/** Resultado de una dimensión (o de la práctica) al pulsar «Listo». */
export interface DimensionRecord {
  dimension: Dimension;
  modo: ModoRespuesta;
  duracionS: number;
  /** Buffer a HZ; NaN donde no hay dato. */
  valores: number[];
  trazoCrudo: RawPoint[];
  toques: number;
  pasadas: number;
  saltosVideo: number;
  tiempoRespuestaS: number | null;
  /**
   * Velocidad de reproducción de la pasada que quedó (el investigador la puede cambiar en cada
   * dimensión). Ausente en sesiones guardadas antes: vale la de la sesión.
   */
  velocidad?: Velocidad;
  /**
   * Solo en la práctica: correlación del trazo con la curva esperada, calculada por la app que la
   * midió (cada una tiene su propia curva). Ausente en sesiones guardadas antes.
   */
  correlacion?: number | null;
}

/** Todo lo necesario para generar los archivos de salida (SPEC §8.3). */
export interface SessionData {
  participante: string;
  condicion: Condicion;
  /** ISO-8601 con el desfase de la hora local, p. ej. 2026-10-05T15:54:46.123-05:00. */
  inicio: string;
  /** Nombre del archivo de video; null si se usó la grabación de ejemplo. */
  grabacion: string | null;
  sincronizacion: Sync;
  /**
   * Tramo del video que se trazó (SPEC §16.8), en segundos del video. Los tiempos de las dimensiones
   * (buffer y trazo crudo) se cuentan desde su inicio. Ausente en sesiones guardadas antes: inicio 0.
   */
  ventana?: Ventana;
  /** Eventos en tiempo del video (no de la ventana). */
  eventos: VideoEvent[];
  modo: ModoRespuesta;
  /** Velocidad con que empezó la sesión; la de cada dimensión está en su registro. */
  velocidad: Velocidad;
  ordenAleatorio: boolean;
  resolucionS: number;
  practica: DimensionRecord | null;
  /** En el orden en que el niño las respondió. */
  dimensiones: DimensionRecord[];
  /**
   * Qué app hizo la sesión. Solo TET la escribe (`tet`, SPEC-tet §10.1), para que los scripts
   * distingan los archivos; en TET-Kid queda ausente y su JSON no cambia.
   */
  app?: 'tet';
  /** La sesión usó la sesión de ejemplo, no una real (SPEC-tet §6). Ausente en TET-Kid. */
  ejemplo?: boolean;
}

export interface FinishedSession {
  session: SessionData;
  /** Resultado del último guardado en IndexedDB: true si quedó guardada en el dispositivo. */
  guardado: Promise<boolean>;
  /** Dimensiones planeadas (sin la práctica). */
  totalDimensiones: number;
  /** El investigador terminó la sesión antes de responder todas las dimensiones. */
  terminadaAntes: boolean;
}

let finishedSession: FinishedSession | null = null;

/** Entrega la sesión terminada a la pantalla final. */
export function setFinished(s: FinishedSession | null): void {
  finishedSession = s;
}

export function takeFinished(): FinishedSession | null {
  const s = finishedSession;
  finishedSession = null;
  return s;
}

/**
 * Las cuatro dimensiones de siempre: las que trae la configuración por defecto de TET-Kid y las
 * de la sesión de ejemplo de TET.
 */
export const DIMENSIONES_POR_DEFECTO: readonly Dimension[] = [
  { nombre: 'Diversión', pregunta: '¿Cuánto te estabas divirtiendo?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Esfuerzo', pregunta: '¿Cuánto esfuerzo estabas haciendo?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Aburrimiento', pregunta: '¿Qué tan aburrido estabas?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Pensar en otra cosa', pregunta: '¿Cuánto pensabas en cosas que no eran el juego?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
];

/** Fisher–Yates sobre una copia. `rand` devuelve [0, 1), como Math.random. */
export function shuffled<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export const APP_VERSION: string = __APP_VERSION__;
