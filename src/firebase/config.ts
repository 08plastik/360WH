import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, Firestore, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const isConfigValid =
  Boolean(firebaseConfig?.projectId) &&
  firebaseConfig.projectId !== 'remixed-project-id' &&
  Boolean(firebaseConfig?.apiKey);

const app = isConfigValid ? initializeApp(firebaseConfig) : null;
let firestoreInstance: Firestore | null = null;
if (app) {
  try {
    firestoreInstance = initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = firestoreInstance;
export const auth = app ? getAuth(app) : null;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const firebaseConfigured = isConfigValid;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{ ok: boolean; offline: boolean; message?: string }> {
  if (!db) {
    return { ok: false, offline: true, message: 'Firebase configuration is missing.' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, offline: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, offline: true, message: 'Firestore client is offline.' };
    }
    // Permission denied on test/connection still confirms active reachability to Firestore backend
    return { ok: true, offline: false };
  }
}

export interface GoogleSignInResult {
  user: User | null;
  cancelled: boolean;
  errorMessage?: string;
}

let inFlightSignIn: Promise<GoogleSignInResult> | null = null;

export async function signInWithGooglePopup(): Promise<GoogleSignInResult> {
  if (!auth) {
    return { user: null, cancelled: false, errorMessage: 'Firebase Auth is not initialized.' };
  }
  if (inFlightSignIn) {
    return inFlightSignIn;
  }

  inFlightSignIn = (async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      return { user: cred.user, cancelled: false };
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return {
          user: null,
          cancelled: true,
          errorMessage: 'Sign-in popup was closed before completing. Continuing in Demo Sandbox Mode.',
        };
      }
      if (code === 'auth/popup-blocked') {
        return {
          user: null,
          cancelled: false,
          errorMessage: 'Browser blocked the sign-in popup. Allow popups for this site and try again.',
        };
      }
      if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
        return {
          user: null,
          cancelled: false,
          errorMessage: `Domain "${currentHost}" belum terdaftar di Firebase Authentication Authorized Domains. Tambahkan domain tersebut di Firebase Console → Authentication → Settings → Authorized domains.`,
        };
      }
      const fallback = err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
      return { user: null, cancelled: false, errorMessage: fallback };
    } finally {
      inFlightSignIn = null;
    }
  })();

  return inFlightSignIn;
}

export async function signOutFirebase() {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch (err) {
    console.warn('Sign out warning:', err);
  }
}
