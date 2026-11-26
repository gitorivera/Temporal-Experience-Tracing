// Herramienta, no prueba: deja los 4 archivos de una sesión de TET en `traces/` de una captura, a
// partir del archivo de configuración que escribió tet-lab, para poder correr encima
// `xdf_a_bids.py` e `integridad.py` (el criterio 3 de SPEC-tet) sin trazar a mano en la tablet.
// Exporta con el mismo código que la app. Sin la variable de entorno no hace nada, así que
// `npm test` la salta:
//
//   TET_CAPTURA="<carpeta de la captura>" npx vitest run tests/trazas-de-prueba.test.ts
//
// Los módulos de Node se piden con un nombre armado a propósito: así TypeScript no los resuelve y
// el proyecto no necesita `@types/node` solo por esta herramienta.
import { it } from 'vitest';
import { parseConfigText } from '../src/tet/config';
import { buildSession } from '../src/tet/session';
import { TraceRecorder } from '../src/tet/trace/recorder';
import { buildAllFiles } from '../src/core/export';
import type { Dimension } from '../src/core/state';

interface Fs {
  readFileSync(ruta: string, cod: string): string;
  readdirSync(ruta: string): string[];
  writeFileSync(ruta: string, texto: string, cod: string): void;
  mkdirSync(ruta: string, opciones: { recursive: boolean }): void;
}

/** Carpeta de la captura (la que tiene el XDF y el archivo de configuración de tet-lab). */
const CARPETA = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.TET_CAPTURA ?? '';

/** Una pasada como la de un niño: tres trazos que cubren todo el eje, con subidas y bajadas. */
function trazar(duracionS: number, dimension: Dimension, semilla: number) {
  const rec = new TraceRecorder(duracionS);
  let ms = 1000;
  const pasos = 60;
  for (let trazo = 0; trazo < 3; trazo++) {
    const desde = (duracionS * trazo) / 3;
    const hasta = (duracionS * (trazo + 1)) / 3;
    rec.begin(desde, 0.5 + 0.3 * Math.sin(semilla + trazo), ms);
    for (let i = 1; i <= pasos; i++) {
      const t = desde + ((hasta - desde) * i) / pasos;
      const v = 0.5 + 0.4 * Math.sin(semilla + t / 12);
      ms += 120;
      rec.move(t, Math.min(1, Math.max(0, v)), ms);
    }
    rec.end();
    ms += 500;
  }
  return rec.toRecord(dimension, 9.4 + semilla);
}

it.skipIf(CARPETA === '')('escribe los 4 archivos de una sesión de TET en traces/', async () => {
  const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as unknown as Fs;
  const unir = (...partes: string[]) => partes.join('/');

  // El archivo de configuración es el JSON de la carpeta que empieza por `tet_` (el que escribe
  // tet-lab; los de TET empiezan por `TET_` y están en `traces/`).
  const nombre = fs.readdirSync(CARPETA).find((n) => /^tet_.+\.json$/.test(n));
  if (!nombre) throw new Error(`No hay archivo de configuración «tet_….json» en ${CARPETA}`);
  const texto = fs.readFileSync(unir(CARPETA, nombre), 'utf8');
  const r = parseConfigText(texto);
  if (!r.ok) throw new Error(r.errors.join(' | '));
  const config = r.config;

  const s = buildSession({
    config,
    inicio: '2026-11-26T15:12:04.310-05:00',
    practica: null,
    dimensiones: config.dimensiones.map((d, i) => trazar(config.duracionS, d, i + 1)),
  });

  const destino = unir(CARPETA, 'traces');
  fs.mkdirSync(destino, { recursive: true });
  for (const f of buildAllFiles(s)) {
    // `buildAllFiles` ya pone el BOM en los CSV y lo deja fuera del JSON.
    fs.writeFileSync(unir(destino, f.name), f.content, 'utf8');
    console.log(`${f.name}  ${f.content.length} caracteres`);
  }
});
