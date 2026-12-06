/**
 * Formatadores e utilitários de data.
 *
 * Tudo aqui é local-first: `new Date("2026-11-20")` interpreta a string como
 * meia-noite UTC, o que no fuso do Brasil (UTC-3) cai no dia anterior. Por isso
 * toda data de calendário do app é lida por `parseDay`, que monta a data no
 * fuso local ao meio-dia e nunca desloca o dia.
 */

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const BRL_COMPACT = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * Lê um valor em dinheiro digitado por uma pessoa, no jeito brasileiro ou não:
 * "1.234,56", "1234,56", "1,234.56", "42.90", "12.000", "R$ 350", "-10,5".
 *
 * Regras: com ponto e vírgula juntos, o último separador é o decimal; só
 * vírgula é decimal (várias vírgulas são milhar); só ponto é decimal, exceto
 * quando separa grupos de três dígitos ("12.000", "1.234.567").
 * Devolve null quando não há número.
 */
export function parseMoney(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = value.trim();
  if (!text) return null;
  const negative = /^-|^\(.*\)$|-$/.test(text.replace(/r\$\s*/i, ""));
  text = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let normalized;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    normalized = text.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma >= 0) {
    const parts = text.split(",");
    normalized = parts.length > 2 ? parts.join("") : parts.join(".");
  } else if (lastDot >= 0) {
    const grouped = /^\d{1,3}(\.\d{3})+$/.test(text) && !/^0\./.test(text);
    const parts = text.split(".");
    normalized = grouped || parts.length > 2 ? parts.join("") : text;
  } else {
    normalized = text;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -parsed : parsed;
}

export function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  return parseMoney(value) ?? 0;
}

export const brl = (value) => BRL.format(toNumber(value));
export const brlCompact = (value) => BRL_COMPACT.format(toNumber(value));
export const round2 = (value) => Math.round((toNumber(value) + Number.EPSILON) * 100) / 100;
export const pct = (ratio, digits = 0) => `${(toNumber(ratio) * 100).toFixed(digits)}%`;
export const clamp01 = (value) => Math.min(1, Math.max(0, toNumber(value)));

const pad = (n) => String(n).padStart(2, "0");

/** Data local no formato YYYY-MM-DD (sem passar por UTC). */
export function toISODay(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** YYYY-MM-DD (ou ISO completo) -> Date local ao meio-dia. */
export function parseDay(value) {
  if (value instanceof Date) return value;
  const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export const todayISO = () => toISODay(new Date());

export const monthKeyOf = (value) => String(value).slice(0, 7);
export const currentMonthKey = () => monthKeyOf(todayISO());

export function addMonthsToKey(key, delta) {
  const [y, m] = key.split("-").map(Number);
  const date = new Date(y, m - 1 + delta, 1, 12);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function monthLabel(key) {
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    parseDay(`${key}-01`),
  );
}

export function shortMonthLabel(key) {
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" })
    .format(parseDay(`${key}-01`))
    .replace(".", "");
}

export function dayLabel(value) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(
    parseDay(value),
  );
}

export function fullDayLabel(value) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(
    parseDay(value),
  );
}

/** Dias inteiros entre hoje e a data informada (positivo = futuro). */
export function daysUntil(value, from = new Date()) {
  const target = parseDay(value);
  const base = parseDay(toISODay(from));
  return Math.round((target - base) / 86_400_000);
}

export function dueLabel(value, from = new Date()) {
  const days = daysUntil(value, from);
  if (days === 0) return "vence hoje";
  if (days === 1) return "vence amanhã";
  if (days > 1) return `vence em ${days} dias`;
  if (days === -1) return "venceu ontem";
  return `venceu há ${-days} dias`;
}

export function timeLabel(date = new Date()) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(date);
}

/** Momento "hoje, 10:15" no formato usado nos lançamentos. */
export function momentLabel(isoDateTime) {
  const date = isoDateTime instanceof Date ? isoDateTime : new Date(isoDateTime);
  const days = daysUntil(toISODay(date));
  const when = days === 0 ? "hoje" : days === -1 ? "ontem" : fullDayLabel(toISODay(date));
  return `${when}, ${timeLabel(date)}`;
}

export function uid(prefix = "id") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
