/**
 * Persistência em duas camadas.
 *
 * - Sem configuração do Firebase: localStorage, síncrono, offline-first.
 * - Com as variáveis VITE_FIREBASE_*: um único documento no Firestore
 *   (`appState/main`) observado em tempo real por `onSnapshot`.
 *
 * O SDK do Firebase entra por `import()` dinâmico: quem roda só com storage
 * local não baixa 300 kB de Firestore no primeiro carregamento.
 *
 * O documento guarda o estado inteiro mais um `updatedAt` numérico. É esse
 * número que evita o eco: um snapshot que chega com versão igual ou anterior à
 * última escrita local é ignorado, então a interface não "volta no tempo"
 * quando a gravação ainda não propagou.
 */
const env = import.meta.env;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const hasFirebase = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
export const backend = hasFirebase ? "firestore" : "local";

const LOCAL_KEY = "clezio.state.v1";
const LOCAL_OWNER_KEY = "clezio.state.owner";
const USERS_COLLECTION = "users";
const STATE_DOC = "state";
const STATE_ID = "current";

let connection = null;
// Contador de escritas locais pendentes: evita que o onSnapshot trate nosso
// próprio eco como atualização remota (dossiê 5.1C — relógio do cliente).
let pendingWrites = 0;

/** Carrega o SDK e devolve { db, api } uma única vez. */
function connect() {
  connection ??= (async () => {
    if (!hasFirebase) throw new Error("Firebase não configurado.");
    const [{ getApps, initializeApp }, api] = await Promise.all([
      import("firebase/app"),
      import("firebase/firestore"),
    ]);
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    return { db: api.getFirestore(app), api };
  })();
  return connection;
}

export function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Grava o cache do aparelho. Com a nuvem, `owner` é a conta dona dos dados:
 * assim outra conta que entrar neste aparelho não herda o que não é dela.
 */
export function saveLocal(state, owner) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
    if (owner) localStorage.setItem(LOCAL_OWNER_KEY, owner);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalOwner() {
  try {
    return localStorage.getItem(LOCAL_OWNER_KEY);
  } catch {
    return null;
  }
}

/**
 * Dados do aparelho que podem ir para uma conta nova na nuvem: só os que não
 * têm dono (de antes da nuvem) ou que já são desta conta.
 */
export function localSeedFor(uid, local, owner) {
  if (!local) return null;
  return !owner || owner === uid ? local : null;
}

/** Ao sair da conta: apaga do aparelho tudo que é da conta (dados, conversa da IA, chave do link). */
export const DEVICE_KEYS = [
  LOCAL_KEY,
  LOCAL_OWNER_KEY,
  "clezio.state.backup.v1",
  "ai.chat.cache",
  "clezio.external.v1",
  "clezio.external.queue.v1",
  "clezio.push.v1",
];

export function clearDeviceData(storage = typeof localStorage === "undefined" ? null : localStorage) {
  if (!storage) return;
  for (const key of DEVICE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      /* segue */
    }
  }
}

export function clearLocal() {
  try {
    localStorage.removeItem(LOCAL_KEY);
  } catch {
    /* sem storage o app segue em memória */
  }
}

/**
 * Observa o documento remoto e devolve a função de cancelamento. Sem Firebase,
 * devolve um no-op — o chamador não precisa saber qual backend está ativo.
 */
export function watchRemote(uid, onState, onError) {
  if (!hasFirebase || !uid) return () => {};

  let stop = () => {};
  let cancelled = false;

  connect()
    .then(({ db, api }) => {
      if (cancelled) return;
      stop = api.onSnapshot(
        api.doc(db, USERS_COLLECTION, uid, STATE_DOC, STATE_ID),
        (snapshot) => {
          // Conta nova (sem nada salvo ainda) também avisa: senão o app fica
          // esperando para sempre e não grava nem sincroniza nada.
          if (!snapshot.exists()) {
            onState(null, 0);
            return;
          }
          const data = snapshot.data();
          if (!data?.state) {
            onState(null, 0);
            return;
          }
          // Eco da própria escrita: ignora.
          if (pendingWrites > 0) {
            pendingWrites -= 1;
            return;
          }
          const updatedAt = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Number(data.updatedAt) || 0;
          onState(data.state, updatedAt);
        },
        (error) => onError?.(error),
      );
    })
    .catch((error) => onError?.(error));

  return () => {
    cancelled = true;
    stop();
  };
}

/** Migra o documento legado appState/main para users/{uid}/state/current (uma vez). */
export async function migrateLegacy(uid) {
  if (!hasFirebase || !uid) return false;
  const { db, api } = await connect();
  const legacy = await api.getDoc(api.doc(db, "appState", "main"));
  if (!legacy.exists()) return false;
  const current = await api.getDoc(api.doc(db, USERS_COLLECTION, uid, STATE_DOC, STATE_ID));
  if (current.exists()) return false; // já migrado
  const data = legacy.data();
  if (data?.state) {
    await api.setDoc(api.doc(db, USERS_COLLECTION, uid, STATE_DOC, STATE_ID), {
      state: data.state,
      updatedAt: api.serverTimestamp(),
      savedAt: new Date().toISOString(),
      migratedFrom: "appState/main",
    });
    return true;
  }
  return false;
}

export async function saveRemote(uid, state) {
  if (!hasFirebase || !uid) return false;
  const { db, api } = await connect();
  pendingWrites += 1;
  try {
    await api.setDoc(
      api.doc(db, USERS_COLLECTION, uid, STATE_DOC, STATE_ID),
      // Sem merge: o documento inteiro é substituído. Com merge o Firestore
      // juntava os mapas (categorias, metas, campos) e o que foi apagado voltava.
      { state, updatedAt: api.serverTimestamp(), savedAt: new Date().toISOString() },
    );
    return true;
  } catch (error) {
    pendingWrites = Math.max(0, pendingWrites - 1);
    throw error;
  }
}
