/**
 * Autenticação Firebase (dossiê 5.1B, P0).
 *
 * Entrada por e-mail/senha (provider de telefone fica como próximo passo —
 * casa melhor com o WhatsApp, mas exige reCAPTCHA e projeto real). O SDK entra
 * por import dinâmico: sem Firebase configurado, nada disso é baixado.
 */
import { hasFirebase } from "./persistence.js";

let authModule = null;
let authInstance = null;

async function connectAuth() {
  if (authModule) return authModule;
  if (!hasFirebase) throw new Error("Firebase não configurado.");
  const [{ getApps, initializeApp }, auth] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
  ]);
  const env = import.meta.env;
  const config = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  };
  const app = getApps().length ? getApps()[0] : initializeApp(config);
  authInstance = auth.getAuth(app);
  authModule = auth;
  return authModule;
}

export async function watchAuth(callback) {
  if (!hasFirebase) {
    callback(null);
    return () => {};
  }
  const auth = await connectAuth();
  return auth.onAuthStateChanged(authInstance, (user) => callback(user));
}

export async function signInWithEmail(email, password) {
  const auth = await connectAuth();
  const credential = await auth.signInWithEmailAndPassword(authInstance, email, password);
  return credential.user;
}

export async function signUpWithEmail(email, password) {
  const auth = await connectAuth();
  const credential = await auth.createUserWithEmailAndPassword(authInstance, email, password);
  return credential.user;
}

// --- Telefone (provider recomendado pelo dossiê: casa com o WhatsApp) ---

export async function createRecaptchaVerifier(containerId, size = "invisible") {
  const auth = await connectAuth();
  const verifier = new auth.RecaptchaVerifier(authInstance, containerId, { size });
  await verifier.render();
  return verifier;
}

export async function sendPhoneCode(phoneNumber, verifier) {
  const auth = await connectAuth();
  const confirmation = await auth.signInWithPhoneNumber(authInstance, phoneNumber, verifier);
  return confirmation;
}

export async function confirmPhoneCode(confirmation, code) {
  const result = await confirmation.confirm(code);
  return result.user;
}

export async function signOutUser() {
  if (!authInstance) return;
  const auth = await connectAuth();
  await auth.signOut(authInstance);
}

export function currentUser() {
  return authInstance?.currentUser ?? null;
}
