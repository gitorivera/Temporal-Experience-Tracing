// Trazo retrospectivo de una dimensión de TET (SPEC-tet §8.4–§8.6), sin DOM: trazos del dedo,
// deshacer, huecos y el registro que se exporta.
//
// La diferencia con TET-Kid: aquí no hay pasadas que avanzan con el video. El niño ve el eje
// completo y dibuja; volver sobre un tramo lo sobrescribe, porque `setRange` acepta los dos
// puntos en cualquier orden.
import type { Dimension, DimensionRecord, RawPoint } from '../../core/state';
import { HZ, Trace } from '../../core/trace';

/** Cuántos trazos se pueden deshacer. */
export const MAX_DESHACER = 20;

/**
 * Tolerancia de «Listo»: un hueco de hasta 2 muestras (0,2 s) no cuenta. Sin ella, empezar el
 * trazo a dos píxeles del borde ya haría saltar el aviso (SPEC-tet §8.6).
 */
export const TOLERANCIA_MUESTRAS = 2;

/** Resultado de pulsar «Listo»: sin línea, línea con huecos o línea completa. */
export type ReadyCheck = 'vacia' | 'incompleta' | 'completa';

/** Tramo sin dibujar, en segundos de la sesión. */
export interface Hueco {
  desde: number;
  hasta: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export class TraceRecorder {
  readonly trace: Trace;
  /** Trazos hechos (cada gesto del dedo, de pointerdown a pointerup). */
  trazos = 0;
  /** Cambios de valor registrados, con el número de trazo en `pasada`. */
  raw: RawPoint[] = [];

  /** Último punto del dedo del trazo en curso; null si el dedo no está abajo. */
  private ultimo: { t: number; v: number } | null = null;
  /** Copia del buffer antes de cada trazo, para «Deshacer». */
  private historial: Float64Array[] = [];

  constructor(duration: number) {
    this.trace = new Trace(duration);
  }

  get duration(): number {
    return this.trace.duration;
  }

  /** El dedo está abajo. */
  get dibujando(): boolean {
    return this.ultimo !== null;
  }

  get puedeDeshacer(): boolean {
    return this.historial.length > 0;
  }

  /** El niño pone el dedo: empieza un trazo. */
  begin(t: number, v: number, ms: number): void {
    if (!Number.isFinite(t) || !Number.isFinite(v)) return;
    if (this.ultimo) this.end();
    this.historial.push(Float64Array.from(this.trace.values));
    if (this.historial.length > MAX_DESHACER) this.historial.shift();
    this.trazos++;
    const vv = clamp01(v);
    this.ultimo = { t, v: vv };
    this.trace.setRange(t, vv, t, vv);
    this.pushRaw(t, vv, ms);
  }

  /** El niño mueve el dedo: se rellena desde el punto anterior hasta este. */
  move(t: number, v: number, ms: number): void {
    const prev = this.ultimo;
    if (!prev || !Number.isFinite(t) || !Number.isFinite(v)) return;
    const vv = clamp01(v);
    this.trace.setRange(prev.t, prev.v, t, vv);
    this.ultimo = { t, v: vv };
    const last = this.raw[this.raw.length - 1];
    if (!last || last.v !== vv) this.pushRaw(t, vv, ms);
  }

  /** El niño levanta el dedo. */
  end(): void {
    this.ultimo = null;
  }

  /** Deshace el último trazo. Devuelve false si no había ninguno. */
  undo(): boolean {
    const prev = this.historial.pop();
    if (!prev) return false;
    this.trace.values.set(prev);
    this.raw = this.raw.filter((p) => p.pasada !== this.trazos);
    this.trazos--;
    this.ultimo = null;
    return true;
  }

  /** Borra la dimensión entera y empieza en blanco. */
  reset(): void {
    this.trace.clear();
    this.raw = [];
    this.trazos = 0;
    this.historial = [];
    this.ultimo = null;
  }

  coverage(): number {
    return this.trace.coverage();
  }

  /** Tramos sin dibujar, en segundos; vacío si la línea está completa. */
  huecos(): Hueco[] {
    const out: Hueco[] = [];
    const vals = this.trace.values;
    let inicio = -1;
    for (let i = 0; i < vals.length; i++) {
      const vacio = Number.isNaN(vals[i]!);
      if (vacio && inicio < 0) inicio = i;
      if (!vacio && inicio >= 0) {
        out.push({ desde: inicio / HZ, hasta: (i - 1) / HZ });
        inicio = -1;
      }
    }
    if (inicio >= 0) out.push({ desde: inicio / HZ, hasta: (vals.length - 1) / HZ });
    return out;
  }

  check(): ReadyCheck {
    const vals = this.trace.values;
    let faltan = 0;
    for (let i = 0; i < vals.length; i++) if (Number.isNaN(vals[i]!)) faltan++;
    if (faltan === vals.length) return 'vacia';
    return faltan > TOLERANCIA_MUESTRAS ? 'incompleta' : 'completa';
  }

  /**
   * Registro de la dimensión. Las columnas son las de siempre (SPEC-tet §10.1): `pasadas` son los
   * trazos, `toques` los cambios de valor y `saltosVideo` siempre 0, porque no hay video.
   */
  toRecord(dimension: Dimension, tiempoRespuestaS: number | null): DimensionRecord {
    return {
      dimension: { ...dimension },
      modo: 'trazo',
      duracionS: this.duration,
      valores: Array.from(this.trace.values),
      trazoCrudo: this.raw.map((p) => ({ ...p })),
      toques: this.raw.length,
      pasadas: this.trazos,
      saltosVideo: 0,
      tiempoRespuestaS,
      velocidad: 1,
    };
  }

  private pushRaw(t: number, v: number, ms: number): void {
    this.raw.push({ pasada: this.trazos, t, v, ms });
  }
}
