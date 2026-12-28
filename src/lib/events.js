/**
 * Compromissos da agenda (dentista, reunião...): sem valor, só data e hora.
 * Avisa 3 dias antes, 1 dia antes e no dia.
 */
import { daysUntil, parseDay, toISODay, uid } from "./format.js";

export const EVENT_STEPS = [3, 1, 0];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeEvent(input) {
  const date = String(input?.date ?? "").slice(0, 10);
  const time = String(input?.time ?? "").slice(0, 5);
  return {
    id: input?.id || uid("event"),
    title: String(input?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Compromisso",
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : toISODay(),
    time: TIME.test(time) ? time : "",
    notes: String(input?.notes ?? "").slice(0, 300),
    alertsSent: input?.alertsSent && typeof input.alertsSent === "object" ? input.alertsSent : {},
  };
}

const minutesOf = (time) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : 24 * 60);

/** De hoje em diante, em ordem de data e hora. */
export function upcomingEvents(events, now = new Date()) {
  const today = toISODay(now);
  return (events ?? [])
    .filter((event) => event.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || minutesOf(a.time) - minutesOf(b.time));
}

export function eventWhen(event, from = new Date()) {
  const days = daysUntil(event.date, from);
  const when = days === 0 ? "hoje" : days === 1 ? "amanhã" : `em ${days} dias, ${event.date.slice(8)}/${event.date.slice(5, 7)}`;
  return event.time ? `${when} às ${event.time}` : when;
}

/**
 * Avisos de um compromisso: 09:30 nos dias anteriores. No dia, 1 hora antes do
 * horário marcado (nunca antes das 7h, a não ser que o compromisso seja cedo) ou 09:30.
 */
export function eventAlarms(event) {
  return EVENT_STEPS.map((step) => {
    const at = parseDay(event.date);
    at.setDate(at.getDate() - step);
    if (step === 0 && event.time) {
      const target = minutesOf(event.time);
      const lead = target - 60 >= 7 * 60 ? target - 60 : Math.max(0, Math.min(target - 15, 7 * 60));
      at.setHours(Math.floor(lead / 60), lead % 60, 0, 0);
    } else at.setHours(9, 30, 0, 0);
    return { step, at };
  });
}

/** Avisos devidos com o app aberto: cada etapa uma vez. */
export function dueEventSteps(events, now = new Date()) {
  return upcomingEvents(events, now)
    .map((event) => ({
      event,
      steps: eventAlarms(event).filter(({ step, at }) => at <= now && !event.alertsSent[step]).map(({ step }) => step),
    }))
    .filter((entry) => entry.steps.length);
}

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const HINT = /\b(dentista|consulta|medic[oa]|exame|reuniao|compromisso|agendar?|agenda|marcar?|marca|aniversario|lembr\w*|visita|viagem|entrevista|curso|aula|vacina|cabeleireiro|barbeiro)\b/;
const plain = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** "Dentista 13 de janeiro às 14h" → compromisso para conferir, ou null. Frase com valor em dinheiro não é compromisso. */
export function parseEvent(text, now = new Date()) {
  // Sem acento, cada letra continua na mesma posição: o título sai do texto original.
  const original = String(text ?? "").normalize("NFC");
  const raw = plain(original);
  const blank = (word) => " ".repeat(word.length);
  if (!HINT.test(raw) || /r\$|\breais\b|\d+,\d{2}\b|\?/.test(raw)) return null;
  let rest = raw;
  let date = null;
  const day = (y, m, d) => new Date(y, m, d, 12);
  const next = (m, d) => {
    const candidate = day(now.getFullYear(), m, d);
    return toISODay(candidate) < toISODay(now) ? day(now.getFullYear() + 1, m, d) : candidate;
  };
  const take = (regex, build) => {
    if (date) return;
    const match = regex.exec(rest);
    const built = match && build(match);
    if (!built || Number.isNaN(built.getTime())) return;
    date = built;
    rest = rest.replace(match[0], blank);
  };
  const valid = (m, d) => m >= 0 && m < 12 && d >= 1 && d <= new Date(now.getFullYear(), m + 1, 0).getDate();

  let time = "";
  const clock = /(?:\bas?\s+)?\b([01]?\d|2[0-3])\s*(?:h|:|hs|horas?)\s*([0-5]\d)?\b(?:\s*(?:min\w*))?/.exec(rest);
  if (clock) {
    let hour = Number(clock[1]);
    if (hour < 12 && /\bda (tarde|noite)\b/.test(rest)) hour += 12;
    time = `${String(hour).padStart(2, "0")}:${clock[2] ?? "00"}`;
    rest = rest.replace(clock[0], blank);
  }
  rest = rest.replace(/\bda (manha|tarde|noite)\b/g, blank);

  take(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/, ([, d, m, y]) => {
    if (!valid(m - 1, Number(d))) return null;
    return y ? day(Number(y) < 100 ? 2000 + Number(y) : Number(y), m - 1, Number(d)) : next(m - 1, Number(d));
  });
  take(new RegExp(`\\b(?:dia\\s+)?(\\d{1,2})\\s+(?:de\\s+)?(${MONTHS.join("|")})(?:\\s+de\\s+(\\d{4}))?\\b`), ([, d, name, y]) => {
    const m = MONTHS.indexOf(name);
    if (!valid(m, Number(d))) return null;
    return y ? day(Number(y), m, Number(d)) : next(m, Number(d));
  });
  take(/\bdepois de amanha\b/, () => day(now.getFullYear(), now.getMonth(), now.getDate() + 2));
  take(/\bamanha\b/, () => day(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  take(/\bhoje\b/, () => day(now.getFullYear(), now.getMonth(), now.getDate()));
  take(/\bdia\s+(\d{1,2})\b/, ([, d]) => {
    const wanted = Number(d);
    if (wanted < 1 || wanted > 31) return null;
    for (let add = wanted < now.getDate() ? 1 : 0; add < 4; add += 1) {
      const candidate = day(now.getFullYear(), now.getMonth() + add, wanted);
      if (candidate.getDate() === wanted) return candidate;
    }
    return null;
  });
  take(new RegExp(`\\b(${WEEKDAYS.join("|")})(?:[- ]feira)?\\b`), ([, name]) => {
    const add = (WEEKDAYS.indexOf(name) - now.getDay() + 7) % 7 || 7;
    return day(now.getFullYear(), now.getMonth(), now.getDate() + add);
  });
  if (!date) return null;

  const kept = rest
    .replace(/\b(agendar?|agenda|marcar?|marca|lembr\w*|me|compromisso|de|do|da|no|na|para|pra|que|tenho|dia|as|um|uma)\b/g, blank)
    .replace(/[.,;]/g, " ");
  const title = [...original].map((char, k) => (kept[k] === " " ? " " : char)).join("").replace(/\s+/g, " ").trim();
  return { title: title ? title[0].toUpperCase() + title.slice(1) : "Compromisso", date: toISODay(date), time };
}
