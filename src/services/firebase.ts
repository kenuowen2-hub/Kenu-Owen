import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import fileConfig from '../../firebase-applet-config.json';

export const SHARED_LEGACY_PROJECT_ID = 'savvy-mountain-j3kqt';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'kenuowen2@gmail.com';

export interface FirebaseResolvedConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
}

function readEnv(key: keyof ImportMetaEnv): string {
  const val = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env[key] : undefined;
  return typeof val === 'string' ? val.trim() : '';
}

export const resolvedFirebaseConfig: FirebaseResolvedConfig = {
  projectId: readEnv('VITE_FIREBASE_PROJECT_ID') || fileConfig.projectId || '',
  appId: readEnv('VITE_FIREBASE_APP_ID') || fileConfig.appId || '',
  apiKey: readEnv('VITE_FIREBASE_API_KEY') || fileConfig.apiKey || '',
  authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || fileConfig.authDomain || '',
  firestoreDatabaseId:
    readEnv('VITE_FIREBASE_DATABASE_ID') || fileConfig.firestoreDatabaseId || '(default)',
  storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || fileConfig.storageBucket || '',
  messagingSenderId:
    readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || fileConfig.messagingSenderId || '',
  measurementId:
    readEnv('VITE_FIREBASE_MEASUREMENT_ID') || fileConfig.measurementId || '',
};

export function isValidDedicatedFirebaseConfig(cfg: Partial<FirebaseResolvedConfig>): boolean {
  const projectId = (cfg.projectId ?? '').trim();
  const apiKey = (cfg.apiKey ?? '').trim();
  const appId = (cfg.appId ?? '').trim();
  if (!projectId || !apiKey || !appId) return false;
  if (projectId === SHARED_LEGACY_PROJECT_ID) return false;
  if (
    projectId.startsWith('REPLACE_WITH_') ||
    apiKey.startsWith('REPLACE_WITH_') ||
    appId.startsWith('REPLACE_WITH_') ||
    projectId === 'remixed-project-id'
  ) {
    return false;
  }
  return true;
}

export const IS_FIREBASE_CONFIGURED = isValidDedicatedFirebaseConfig(resolvedFirebaseConfig);
export const FIREBASE_PROJECT_ID = resolvedFirebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = resolvedFirebaseConfig.firestoreDatabaseId || '(default)';

const app = getApps().length
  ? getApp()
  : initializeApp({
      apiKey: resolvedFirebaseConfig.apiKey || 'unconfigured-api-key',
      authDomain: resolvedFirebaseConfig.authDomain || 'unconfigured.firebaseapp.com',
      projectId: resolvedFirebaseConfig.projectId || 'unconfigured-project',
      storageBucket: resolvedFirebaseConfig.storageBucket || '',
      messagingSenderId: resolvedFirebaseConfig.messagingSenderId || '',
      appId: resolvedFirebaseConfig.appId || '1:000000000000:web:000000000000',
      ...(resolvedFirebaseConfig.measurementId
        ? { measurementId: resolvedFirebaseConfig.measurementId }
        : {}),
    });

let firestoreInstance: Firestore;
try {
  const cacheOpts = {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  };
  firestoreInstance =
    FIRESTORE_DATABASE_ID && FIRESTORE_DATABASE_ID !== '(default)'
      ? initializeFirestore(app, cacheOpts, FIRESTORE_DATABASE_ID)
      : initializeFirestore(app, cacheOpts);
} catch {
  firestoreInstance =
    FIRESTORE_DATABASE_ID && FIRESTORE_DATABASE_ID !== '(default)'
      ? getFirestore(app, FIRESTORE_DATABASE_ID)
      : getFirestore(app);
}

export const db = firestoreInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function testConnection(): Promise<{
  ok: boolean;
  error?: string;
  latencyMs?: number;
}> {
  if (!IS_FIREBASE_CONFIGURED) {
    return {
      ok: false,
      error:
        'Dedicated Firebase project is not connected yet. Update firebase-applet-config.json or VITE_FIREBASE_* variables.',
    };
  }
  const started = Date.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, latencyMs: Date.now() - started };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, error: 'Firestore client is offline or misconfigured.' };
    }
    return { ok: true, latencyMs: Date.now() - started };
  }
}
