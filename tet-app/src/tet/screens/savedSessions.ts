// La tabla de sesiones guardadas es común a las dos apps (misma base de IndexedDB): vive en
// core/savedSessions.ts y aquí solo se vuelve a exportar (SPEC-tet §4 y §12).
export { mountSavedSessions } from '../../core/savedSessions';
