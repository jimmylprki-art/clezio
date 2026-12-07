/**
 * Motor de alarmes.
 *
 * Regra do manifesto: os lembretes disparam 10 dias antes, 7 dias antes,
 * 1 dia antes e no dia do vencimento (09:30) — e continuam ativos até que o
 * saldo total do boleto seja quitado, inclusive com baixa parcial.
 *
 * Como um app web só roda com a aba aberta, o alarme é disparado na primeira
 * verificação em que a etapa ficou devida (recuperando etapas perdidas em vez
 * de acumulá-las) e fica visível no painel enquanto houver saldo. Para tocar
 * fora da aba, o caminho é uma notificação push com service worker — fora do
 * escopo desta versão.
 */
import { ALERT_STEPS, billRemaining, isBillSettled } from "./finance.js";
import { daysUntil } from "./format.js";

/**
 * @returns Array<{ bill, days, overdue, steps: number[], newest: number|null }>
 *   apenas boletos com alerta novo ou em atraso.
 */
export function alertsFor(bills, now = new Date()) {
  return bills
    .filter((bill) => !isBillSettled(bill) && billRemaining(bill) > 0)
    .map((bill) => {
      const days = daysUntil(bill.dueDate, now);
      const sent = bill.alertsSent ?? {};
      // Etapas já vencidas e ainda não registradas: entram todas de uma vez
      // para não repetir o mesmo alarme a cada minuto.
      const steps = ALERT_STEPS.filter((step) => days <= step && !sent[step]);
      return { bill, days, overdue: days < 0, steps, newest: steps.length ? Math.min(...steps) : null };
    })
    .filter((entry) => entry.steps.length > 0);
}

export function upcomingAlerts(bills, now = new Date()) {
  return bills
    .filter((bill) => !isBillSettled(bill))
    .map((bill) => ({ bill, days: daysUntil(bill.dueDate, now) }))
    .filter((entry) => entry.days <= 10)
    .sort((a, b) => a.days - b.days);
}

let audioContext = null;

/** Toque de despertador (~8 s: grupos de 4 bipes) via Web Audio API — sem arquivo de áudio no bundle. */
export function playAlarmTone() {
  try {
    const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioCtx) return false;

    audioContext ??= new AudioCtx();
    if (audioContext.state === "suspended") void audioContext.resume();

    const start = audioContext.currentTime + 0.02;
    const notes = [];
    for (let group = 0; group < 7; group += 1) {
      for (let beep = 0; beep < 4; beep += 1) notes.push({ frequency: 2000, offset: group * 1.1 + beep * 0.15 });
    }

    for (const { frequency, offset } of notes) {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const at = start + offset;

      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.005);
      gain.gain.setValueAtTime(0.2, at + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);

      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.1);
    }
    return true;
  } catch {
    return false;
  }
}

export function notificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

export function notificationPermission() {
  return notificationsSupported() ? Notification.permission : "unsupported";
}

export async function requestNotificationPermission() {
  if (!notificationsSupported()) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  return Notification.requestPermission();
}

export async function showNotification(title, body) {
  // Caminho nativo (Capacitor): notificação local do sistema, funciona com o app fechado.
  try {
    const capacitor = window.Capacitor;
    if (capacitor?.isNativePlatform?.()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Date.now() % 2147483647,
            title,
            body,
            smallIcon: "ic_stat_clezio",
          },
        ],
      });
      return true;
    }
  } catch {
    /* cai no caminho web abaixo */
  }

  if (!notificationsSupported() || Notification.permission !== "granted") return false;
  try {
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}
