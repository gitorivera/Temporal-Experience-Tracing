// Armado de la sesión de TET que se exporta y se guarda (SPEC-tet §10). Sin DOM: la pantalla de
// trazado solo junta los registros y llama aquí.
import type { VideoEvent } from '../core/events';
import type { DimensionRecord, SessionData } from '../core/state';
import type { Marcador } from './axis';
import type { Config } from './state';

/**
 * Los marcadores del eje se exportan en la lista `eventos` del JSON, que es donde los scripts
 * esperan los momentos de la sesión. `t` ya va en segundos de la sesión.
 */
export function marcadoresAEventos(marcadores: readonly Marcador[]): VideoEvent[] {
  return marcadores.map((m) => ({ t: m.t, label: m.etiqueta, icon: m.icono ?? '' }));
}

export interface SessionInput {
  config: Config;
  /** ISO-8601 con el desfase local: cuándo empezó a trazar. */
  inicio: string;
  practica: DimensionRecord | null;
  dimensiones: readonly DimensionRecord[];
}

/**
 * Sesión en el formato común (SPEC-tet §10.1): `modo` siempre «trazo», `velocidad` siempre 1,
 * sin grabación, y la ventana es la sesión completa, así que `tiempo_video_s` cuenta los segundos
 * de la sesión desde 0.
 */
export function buildSession(x: SessionInput): SessionData {
  const c = x.config;
  return {
    participante: c.participante,
    condicion: c.condicion,
    inicio: x.inicio,
    grabacion: null,
    sincronizacion: c.sincronizacion,
    ventana: { inicioS: 0, finS: c.duracionS },
    eventos: marcadoresAEventos(c.marcadores),
    modo: 'trazo',
    velocidad: 1,
    ordenAleatorio: c.ordenAleatorio,
    resolucionS: c.resolucionS,
    practica: x.practica,
    // Copia: cada guardado lleva las dimensiones terminadas hasta ese momento.
    dimensiones: [...x.dimensiones],
    app: 'tet',
    ejemplo: c.ejemplo,
  };
}
