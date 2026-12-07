/**
 * Agenda no sistema do celular (Capacitor LocalNotifications) o plano de
 * scheduledAlarms.js. Só roda no app instalado (Android/iPhone); no navegador
 * não faz nada e o app continua com o alarme da aba aberta.
 */
import { plannedAlarms } from "./scheduledAlarms.js";

/**
 * Canal com som de despertador (res/raw/despertador.wav, ~24 s). O Android não
 * deixa trocar o som de um canal já criado, por isso o canal é novo e o antigo
 * ("clezio-alarmes", som curto) é apagado.
 */
export const CHANNEL_ID = "clezio-despertador";
export const ALARM_SOUND = "despertador.wav";
const OLD_CHANNELS = ["clezio-alarmes"];

export const isNativeApp = () =>
  typeof window !== "undefined" && Boolean(window.Capacitor?.isNativePlatform?.());

let plugin = null;
async function notifications() {
  plugin ??= (await import("@capacitor/local-notifications")).LocalNotifications;
  return plugin;
}

let prepared = false;
async function prepare(api) {
  if (prepared) return true;
  let perm = await api.checkPermissions();
  if (perm.display === "prompt" || perm.display === "prompt-with-rationale") perm = await api.requestPermissions();
  if (perm.display !== "granted") return false;
  if (window.Capacitor?.getPlatform?.() === "android") {
    // Canal com prioridade máxima: acende a tela e toca o som mesmo com o celular bloqueado.
    for (const id of OLD_CHANNELS) {
      try {
        await api.deleteChannel({ id });
      } catch {
        /* não existia */
      }
    }
    await api.createChannel({
      id: CHANNEL_ID,
      name: "Alarmes de vencimento",
      description: "Boletos e Pix: toca como despertador",
      importance: 5,
      visibility: 1,
      vibration: true,
      sound: ALARM_SOUND,
    });
  }
  prepared = true;
  return true;
}

/** Android 12+: alarme no minuto exato precisa de permissão; sem ela pode atrasar alguns minutos. */
export async function exactAlarmStatus() {
  if (!isNativeApp() || window.Capacitor?.getPlatform?.() !== "android") return "granted";
  try {
    const api = await notifications();
    return (await api.checkExactNotificationSetting()).exact_alarm;
  } catch {
    return "granted";
  }
}

export async function openExactAlarmSettings() {
  try {
    const api = await notifications();
    await api.changeExactNotificationSetting();
  } catch {
    /* sem a tela de ajuste neste aparelho */
  }
}

let lastSignature = "";

/** Refaz os alarmes agendados. Devolve quantos ficaram agendados (ou null fora do app). */
export async function syncNativeAlarms(state, now = new Date()) {
  if (!isNativeApp()) return null;
  const plan = plannedAlarms(state, now);
  const signature = plan.map((alarm) => `${alarm.id}@${alarm.at.getTime()}:${alarm.body}`).join("|");
  if (signature === lastSignature) return plan.length;

  const api = await notifications();
  if (!(await prepare(api))) return 0;

  const pending = await api.getPending();
  if (pending.notifications.length) {
    await api.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  }
  if (plan.length) {
    await api.schedule({
      notifications: plan.map((alarm) => ({
        id: alarm.id,
        title: alarm.title,
        body: alarm.body,
        schedule: { at: alarm.at, allowWhileIdle: true },
        channelId: CHANNEL_ID,
        sound: ALARM_SOUND,
        smallIcon: "ic_stat_clezio",
        extra: alarm.billId ? { billId: alarm.billId } : null,
      })),
    });
  }
  lastSignature = signature;
  return plan.length;
}

/** Ao sair da conta: nenhum alarme da conta fica agendado no aparelho. */
export async function cancelNativeAlarms() {
  if (!isNativeApp()) return;
  try {
    const api = await notifications();
    const pending = await api.getPending();
    if (pending.notifications.length) {
      await api.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    lastSignature = "";
  } catch {
    /* segue */
  }
}
