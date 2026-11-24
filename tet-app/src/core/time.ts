// Formato de tiempo de las dos apps.

/** Segundos a «m:ss» (se redondea hacia abajo; nunca negativo). */
export function formatTime(s: number): string {
  const x = Math.max(0, Math.floor(s));
  return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
}
