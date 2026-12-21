import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  type AppCheck,
  getToken,
  initializeAppCheck,
  ReCaptchaV3Provider,
} from 'firebase/app-check';
import {
  GoogleAuthProvider,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let appCheckInstance: AppCheck | null = null;
if (typeof window !== 'undefined' && firebaseConfig.recaptchaSiteKey) {
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(firebaseConfig.recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    appCheckInstance = null;
  }
}

export const appCheck = appCheckInstance;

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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function getAppCheckHeader(): Promise<Record<string, string>> {
  if (!appCheckInstance) return {};
  try {
    const tokenRes = await getToken(appCheckInstance, false);
    if (tokenRes?.token) {
      return { 'X-Firebase-AppCheck': tokenRes.token };
    }
  } catch {
    // Ignore App Check token fetch error when offline or unconfigured
  }
  return {};
}

export async function getCurrentFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const idToken = await getCurrentFirebaseIdToken(false);
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  const appCheckHeader = await getAppCheckHeader();
  Object.assign(headers, appCheckHeader);
  return headers;
}

export async function signInWithGoogleFirebase(): Promise<User | null> {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function deleteCurrentUserAccount(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) return;
  const uid = currentUser.uid;

  // Delete user subcollections cleanly before removing Auth record
  try {
    const convsSnap = await getDocs(collection(db, 'users', uid, 'conversations'));
    for (const convDoc of convsSnap.docs) {
      const msgsSnap = await getDocs(collection(db, 'users', uid, 'conversations', convDoc.id, 'messages'));
      for (const msgDoc of msgsSnap.docs) {
        await deleteDoc(msgDoc.ref);
      }
      await deleteDoc(convDoc.ref);
    }
    for (const sub of ['memories', 'preferences', 'mediaCreations'] as const) {
      const snap = await getDocs(collection(db, 'users', uid, sub));
      for (const item of snap.docs) {
        await deleteDoc(item.ref);
      }
    }
    await deleteDoc(doc(db, 'users', uid));
  } catch {
    // Continue to delete Firebase Auth user even if Firestore was empty/offline
  }

  try {
    await deleteUser(currentUser);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (raw.includes('auth/requires-recent-login')) {
      await reauthenticateWithPopup(currentUser, googleProvider);
      await deleteUser(currentUser);
      return;
    }
    throw err;
  }
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function syncFirebaseUserAccount(params: {
  displayName: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return;

  const userPath = `users/${currentUser.uid}`;
  const ref = doc(db, 'users', currentUser.uid);

  try {
    const existingSnap = await getDoc(ref);
    const safeName = params.displayName.trim().slice(0, 64) || 'ELISA User';
    const contactFields = {
      ...(currentUser.email ? { email: currentUser.email.slice(0, 254) } : {}),
    };
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: currentUser.uid,
        displayName: safeName,
        ...contactFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        ...contactFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      userPath
    );
  }
}
