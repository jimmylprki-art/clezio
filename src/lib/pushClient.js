/**
 * Alarmes por push no navegador (iPhone pela Tela de Início, Android pelo
 * Chrome): este aparelho se inscreve no servidor do Clézio e manda a lista de
 * alarmes; o servidor envia na hora, com a tela desligada e o app fechado.
 * O conteúdo de cada alarme é só título e valor — os dados ficam na conta.
 */
import { idToken } from "./auth.js";
import { plannedAlarms } from "./scheduledAlarms.js";

const BASE = String(import.meta.env.VITE_AI_PROXY_URL || "https://clezio-ia.jimmylprki.workers.dev").replace(/\/+$/, "");
export const PUSH_FLAG = "clezio.push.v1";

const storage = () => (typeof localStorage === "undefined" ? null : localStorage);

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export const isIos = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);

/** "ready" | "needs-home-screen" | "unsupported" | "denied" */
export function pushAvailability() {
  if (isIos() && !isStandalone()) return "needs-home-screen";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ready";
}

export const pushEnabled = () => storage()?.getItem(PUSH_FLAG) === "on" && pushSupported() && Notification.permission === "granted";

async function call(path, body, method = "POST") {
  const token = await idToken();
  if (!token && method !== "GET") throw new Error("Entre na sua conta para ligar os alarmes.");
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `http_${res.status}`), { status: res.status });
  return data;
}

function keyBytes(b64url) {
  const base64 = b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Texto para quando o celular não consegue se registrar no serviço de avisos do Google. */
export function pushErrorMessage(error, { brave = false } = {}) {
  if (error?.name !== "AbortError" && !/push service/i.test(String(error?.message ?? ""))) {
    return error?.message || "Não consegui ligar os alarmes. Tente de novo.";
  }
  return brave
    ? "O Brave vem com os avisos do Google desligados. Nas configurações dele, em Privacidade, ligue \"Usar serviços do Google para mensagens push\", feche o navegador e tente de novo. Ou abra o Clézio no Chrome."
    : "O navegador não conseguiu se registrar no serviço de avisos do Google. Abra o Clézio no Chrome atualizado, confira a internet e o Google Play Services, e tente de novo.";
}

/** Inscreve o aparelho. A primeira tentativa às vezes falha por rede: tenta mais uma vez. */
export async function subscribeDevice(manager, key, wait = 1500) {
  const current = await manager.getSubscription();
  if (current) return current;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await manager.subscribe(options);
  } catch (error) {
    if (error?.name !== "AbortError") throw new Error(pushErrorMessage(error));
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  try {
    return await manager.subscribe(options);
  } catch (error) {
    const brave = typeof navigator !== "undefined" && Boolean(await navigator.brave?.isBrave?.().catch(() => false));
    throw new Error(pushErrorMessage(error, { brave }));
  }
}

/** Precisa ser chamado num toque do usuário (o iPhone exige). */
export async function enablePush() {
  const availability = pushAvailability();
  if (availability === "needs-home-screen") throw new Error("No iPhone, adicione o Clézio à Tela de Início e abra pelo ícone.");
  if (availability !== "ready") throw new Error("Este navegador não recebe alarmes por push.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Permissão de notificação negada.");
  const registration = await navigator.serviceWorker.ready;
  const { key } = await call("/api/push/key", null, "GET");
  const subscription = await subscribeDevice(registration.pushManager, keyBytes(key));
  await call("/api/push/subscribe", { subscription: subscription.toJSON() });
  storage()?.setItem(PUSH_FLAG, "on");
  lastSignature = "";
}

export async function disablePush() {
  storage()?.removeItem(PUSH_FLAG);
  lastSignature = "";
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await call("/api/push/unsubscribe", { endpoint: subscription.endpoint }).catch(() => {});
      await subscription.unsubscribe();
    }
  } catch {
    /* segue */
  }
}

export async function testPush() {
  const result = await call("/api/push/test", {});
  if (!result.sent) throw new Error("O aviso de teste não saiu. Desligue e ligue os alarmes neste aparelho.");
  return result;
}

let lastSignature = "";

/** Manda ao servidor a lista de alarmes futuros (só se mudou). */
export async function syncPushAlarms(state, now = new Date()) {
  if (!pushEnabled()) return null;
  const alarms = plannedAlarms(state, now).map((alarm) => ({
    id: String(alarm.id),
    at: alarm.at.getTime(),
    title: alarm.title,
    body: alarm.body,
  }));
  const signature = alarms.map((a) => `${a.id}@${a.at}:${a.body}`).join("|");
  if (signature === lastSignature) return alarms.length;
  await call("/api/push/schedule", { alarms });
  lastSignature = signature;
  return alarms.length;
}
