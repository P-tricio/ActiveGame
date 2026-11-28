import { getApps, initializeApp } from 'firebase/app';
import { getDatabase, type Database } from 'firebase/database';

export { PUBLIC_APP_URL } from './protocol';

export const FIREBASE_CONFIG = {
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '',
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? ''
} as const;

let cachedDb: Database | null = null;

export function getRealtimeDb(): Database {
  if (cachedDb) return cachedDb;
  if (!FIREBASE_CONFIG.apiKey || !FIREBASE_CONFIG.databaseURL) {
    throw new Error('Configuración de Firebase no definida (.env.local).');
  }
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  cachedDb = getDatabase(app);
  return cachedDb;
}
