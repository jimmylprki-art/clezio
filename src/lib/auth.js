/**
 * Autenticação Firebase (dossiê 5.1B, P0).
 *
 * Entrada só por e-mail e senha. O SDK entra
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

export async function sendPasswordReset(email) {
  const auth = await connectAuth();
  await auth.sendPasswordResetEmail(authInstance, email);
}

/** Mensagens do Firebase Auth em português, para a tela de entrada. */
export function authErrorMessage(error) {
  const code = error?.code ?? "";
  const messages = {
    "auth/invalid-email": "E-mail inválido.",
    "auth/missing-password": "Digite a senha.",
    "auth/weak-password": "A senha precisa ter pelo menos 8 caracteres.",
    "auth/password-does-not-meet-requirements": "A senha precisa ter pelo menos 8 caracteres.",
    "auth/email-already-in-use": "Já existe uma conta com este e-mail. Use Entrar.",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos e tente de novo.",
    "auth/network-request-failed": "Sem conexão com a internet.",
  };
  return messages[code] ?? "Não consegui entrar agora. Tente de novo.";
}

export async function signOutUser() {
  if (!authInstance) return;
  const auth = await connectAuth();
  await auth.signOut(authInstance);
}

/** Token da sessão para o servidor da IA saber que é um usuário do Clézio. */
export async function idToken() {
  const user = authInstance?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export function currentUser() {
  return authInstance?.currentUser ?? null;
}
