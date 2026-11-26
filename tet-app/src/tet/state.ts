// Configuración y plan de sesión de TET (SPEC-tet §6). El modelo de datos común (dimensiones,
// resultados, sesión) está en core/state.ts y se vuelve a exportar aquí, para que las pantallas
// sigan pidiendo todo a un solo sitio.
export * from '../core/state';

import type { Sync } from '../core/sync';
import type { Condicion, Dimension } from '../core/state';
import type { Marcador } from './axis';

/** Máximo de dimensiones de una sesión (decisión del investigador, 2026-11-24). */
export const MAX_DIMENSIONES = 6;

/** Resolución mínima de `_ventanas.csv`, en segundos. */
export const RESOLUCION_MIN = 0.1;

/**
 * Todo lo que manda el archivo de configuración de `tet-lab` (SPEC-tet §6). En la tablet no se
 * escribe nada de esto: solo la casilla de práctica y, en la sesión de ejemplo, el código del
 * participante y la duración.
 */
export interface Config {
  participante: string;
  condicion: Condicion;
  /** Nombre BIDS de la sesión (`sub-001_ses-001_run-001`); null en la sesión de ejemplo. */
  sesionId: string | null;
  /** Duración de la sesión: el eje va de 0 a aquí. */
  duracionS: number;
  /** Momentos importantes, en segundos de la sesión. */
  marcadores: Marcador[];
  dimensiones: Dimension[];
  ordenAleatorio: boolean;
  practica: boolean;
  /** Paso de `_ventanas.csv`, en segundos. */
  resolucionS: number;
  /** Paso al reloj de LSL (SPEC-tet §10.2); `lslS: null` en la sesión de ejemplo. */
  sincronizacion: Sync;
  /** La sesión no viene de una captura real: los datos solo sirven para probar la app. */
  ejemplo: boolean;
  /** Hora local en que empezó la sesión de juego, tal como la escribió `tet-lab`; null si no viene. */
  inicioLocal: string | null;
}

/** Lo que la pantalla de inicio entrega a la de trazado al pulsar «Comenzar sesión». */
export interface SessionPlan {
  /** Configuración ya validada. */
  config: Config;
  /** Dimensiones en el orden en que se responderán (sin la práctica). */
  orden: Dimension[];
}

let currentPlan: SessionPlan | null = null;

/** Entrega el plan a la siguiente pantalla. */
export function setPlan(plan: SessionPlan | null): void {
  currentPlan = plan;
}

/** Recoge el plan y lo borra del estado global, para que solo una pantalla sea su dueña. */
export function takePlan(): SessionPlan | null {
  const p = currentPlan;
  currentPlan = null;
  return p;
}
