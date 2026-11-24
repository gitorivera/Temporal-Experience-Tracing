// Configuración y plan de sesión de TET-Kid (SPEC §6). El modelo de datos común (dimensiones,
// resultados, sesión) está en core/state.ts y se vuelve a exportar aquí, para que las pantallas
// sigan pidiendo todo a un solo sitio.
export * from '../core/state';

import type { Sync, VideoEvent } from '../core/events';
import type { Dimension, Ventana } from '../core/state';
import type { Box } from './data/flash';
import type { Player } from './players/player';
import type { Condicion, ModoRespuesta, Velocidad } from '../core/state';

export interface Config {
  participante: string;
  condicion: Condicion;
  modo: ModoRespuesta;
  velocidad: Velocidad;
  ordenAleatorio: boolean;
  practica: boolean;
  /** Segundo del destello de sincronización en el video. */
  syncVideoS: number;
  /** Resolución de exportación en segundos (≥ 0,1). */
  resolucionS: number;
  dimensiones: Dimension[];
  /**
   * Recuadro del destello en el video, en coordenadas relativas (SPEC §16.4). Es el mismo en todas
   * las grabaciones del mismo juego y la misma transmisión: la siguiente detección lo prueba primero.
   */
  recuadroDestello: Box | null;
}

/**
 * Lo que la pantalla de configuración entrega a la de trazado al pulsar «Comenzar sesión».
 * El reproductor pasa a ser responsabilidad de quien recibe el plan (debe llamar a destroy()).
 */
export interface SessionPlan {
  /** Configuración validada: solo dimensiones completas, textos sin espacios sobrantes. */
  config: Config;
  /** Video de la partida, ya recortado a la ventana, o la grabación de ejemplo si no se cargó video. */
  player: Player;
  /** Tramo del video que se reproduce y se traza (SPEC §16.8); el video completo con la grabación de ejemplo. */
  ventana: Ventana;
  /** Nombre del archivo de video; null con la grabación de ejemplo. */
  grabacion: string | null;
  sincronizacion: Sync;
  /** Eventos en tiempo del video, ya dentro de [0, duración]; la pantalla de trazado los pasa a la ventana. */
  eventos: VideoEvent[];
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

export const DIMENSIONES_POR_DEFECTO: readonly Dimension[] = [
  { nombre: 'Diversión', pregunta: '¿Cuánto te estabas divirtiendo?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Esfuerzo', pregunta: '¿Cuánto esfuerzo estabas haciendo?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Aburrimiento', pregunta: '¿Qué tan aburrido estabas?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
  { nombre: 'Pensar en otra cosa', pregunta: '¿Cuánto pensabas en cosas que no eran el juego?', etiquetaInferior: 'Nada', etiquetaSuperior: 'Muchísimo' },
];

export function configPorDefecto(): Config {
  return {
    participante: '',
    condicion: 'RM',
    modo: 'trazo',
    velocidad: 1,
    ordenAleatorio: true,
    practica: true,
    syncVideoS: 0,
    resolucionS: 1,
    dimensiones: DIMENSIONES_POR_DEFECTO.map((d) => ({ ...d })),
    recuadroDestello: null,
  };
}
