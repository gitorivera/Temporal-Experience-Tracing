// Arranque de la app TET (sin video): el participante traza la curva completa de la sesión.
// Fase 2: la lógica del eje, del trazo y de la práctica ya está (axis.ts, trace/, practice.ts) y
// aquí se dibuja una muestra del lienzo para poder verla. Las pantallas de verdad —con el dedo,
// las dimensiones, la exportación y el archivo de configuración— llegan en las fases 3 y 4
// (ver SPEC-tet.md §16).
import '../core/styles.css';
import { registerSW } from 'virtual:pwa-register';
import { fitCanvas, readPalette } from '../core/canvas';
import { APP_VERSION } from '../core/state';
import { bufferLength, HZ } from '../core/trace';
import { expectedAt, PRACTICE_DIMENSION, PRACTICE_DURATION, VINETAS } from './practice';
import { AXIS_HEIGHT, drawAxis, drawSession } from './trace/render';

const root = document.getElementById('app');
if (!root) throw new Error('Falta el contenedor #app');

// Precachea todos los recursos para que la app funcione sin conexión.
if ('serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

const seccion = document.createElement('div');
seccion.className = 'researcher';

const h1 = document.createElement('h1');
h1.textContent = 'Trazado de experiencia';
seccion.append(h1);

const lead = document.createElement('p');
lead.className = 'lead';
lead.textContent = 'Versión sin video: la curva se dibuja sobre el eje de la sesión completa.';
seccion.append(lead);

const card = document.createElement('div');
card.className = 'card';

const h2 = document.createElement('h2');
h2.textContent = PRACTICE_DIMENSION.pregunta;
card.append(h2);

const texto = document.createElement('p');
texto.className = 'muted';
texto.textContent =
  'Muestra del lienzo con la historieta de la práctica: el eje de 10 minutos, los marcadores y una ' +
  'curva de ejemplo con un hueco sin dibujar. Todavía no se puede trazar con el dedo.';
card.append(texto);

const lienzo = document.createElement('canvas');
lienzo.style.width = '100%';
lienzo.style.height = '220px';
lienzo.style.display = 'block';
const eje = document.createElement('canvas');
eje.style.width = '100%';
eje.style.height = `${AXIS_HEIGHT}px`;
eje.style.display = 'block';
card.append(lienzo, eje);
seccion.append(card);

const version = document.createElement('p');
version.className = 'muted';
version.textContent = `Versión ${APP_VERSION}`;
seccion.append(version);

root.append(seccion);

// Curva de ejemplo: la esperada de la práctica, con un hueco entre los minutos 4 y 5.
const valores = (() => {
  const n = bufferLength(PRACTICE_DURATION);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / HZ;
    out[i] = t >= 240 && t <= 300 ? NaN : expectedAt(t);
  }
  return out;
})();
const huecos = [{ desde: 240, hasta: 300 }];

function dibujar(): void {
  const paleta = readPalette();
  const fuente = getComputedStyle(document.documentElement).getPropertyValue('--font-text').trim();
  const g = fitCanvas(lienzo);
  if (g) {
    drawSession(g.ctx, g.w, g.h, { duration: PRACTICE_DURATION, values: valores, marcadores: VINETAS, huecos }, paleta);
  }
  const a = fitCanvas(eje);
  if (a) {
    drawAxis(a.ctx, a.w, a.h, { duration: PRACTICE_DURATION, marcadores: VINETAS, fuente }, paleta);
  }
}

new ResizeObserver(dibujar).observe(lienzo);
dibujar();
