// Configuración común de las dos apps web: TET-Kid (src/kid) y TET (src/tet). Cada una compila a
// su propia carpeta (dist/kid, dist/tet) con su propio service worker y su propio ícono, y las dos
// comparten las fuentes de public/.
import { defineConfig, type UserConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export interface AppInfo {
  /** Carpeta de la app: el código en src/<carpeta> y la compilación en dist/<carpeta>. */
  carpeta: 'kid' | 'tet';
  /** Nombre completo en el manifiesto de la PWA. */
  nombre: string;
  /** Nombre corto: lo que queda debajo del ícono en la tablet. */
  nombreCorto: string;
  descripcion: string;
  /** Color de la barra del sistema (el del ícono de la app). */
  color: string;
}

export function appConfig(app: AppInfo): UserConfig {
  const otra = app.carpeta === 'kid' ? 'tet' : 'kid';
  const icono = `icons/${app.carpeta}`;
  return defineConfig({
    root: `src/${app.carpeta}`,
    // Rutas relativas: la app funciona servida desde cualquier subcarpeta.
    base: './',
    // Fuentes e íconos: una sola carpeta para las dos apps.
    publicDir: '../../public',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    build: {
      outDir: `../../dist/${app.carpeta}`,
      emptyOutDir: true,
    },
    plugins: [
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false, // se registra manualmente en main.ts
        includeAssets: ['fonts/*.woff2', `${icono}/*.png`, `${icono}/*.svg`],
        manifest: {
          name: app.nombre,
          short_name: app.nombreCorto,
          description: app.descripcion,
          lang: 'es',
          start_url: './',
          scope: './',
          display: 'fullscreen',
          orientation: 'landscape',
          background_color: '#0f1a2e',
          theme_color: app.color,
          icons: [
            { src: `${icono}/icon-192.png`, sizes: '192x192', type: 'image/png' },
            { src: `${icono}/icon-512.png`, sizes: '512x512', type: 'image/png' },
            { src: `${icono}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Precachear todo para que funcione sin conexión desde la primera carga.
          globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
          // public/ es compartida: no precachear los íconos de la otra app.
          globIgnores: [`**/icons/${otra}/**`],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
        },
        devOptions: { enabled: false },
      }),
    ],
  });
}
