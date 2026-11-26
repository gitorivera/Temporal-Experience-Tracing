// La tabla de sesiones guardadas es común a las dos apps (misma base de IndexedDB): vive en
// core/savedSessions.ts y aquí solo se vuelve a exportar, para no cambiar las importaciones.
export { mountSavedSessions } from '../../core/savedSessions';
