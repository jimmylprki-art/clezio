/**
 * Início no formato "agenda + anel + recado": o que está em aberto, em ordem
 * de urgência, e o resumo do mês em três partes (pago, vencido, a pagar).
 */
import { billRemaining, isBillSettled } from "./finance.js";
import { brl, daysUntil, toISODay } from "./format.js";
import { dueTone } from "./due.js";

export const AGENDA_DAYS = 31;

/** Contas em aberto: atrasadas primeiro, depois por data, até AGENDA_DAYS à frente. */
export function agendaItems(bills, now = new Date()) {
  return bills
    .filter((bill) => !isBillSettled(bill) && billRemaining(bill) > 0 && bill.dueDate)
    .map((bill) => ({ bill, days: daysUntil(bill.dueDate, now), tone: dueTone(bill, now), remaining: billRemaining(bill) }))
    .filter((item) => item.days <= AGENDA_DAYS)
    .sort((a, b) => a.days - b.days || b.remaining - a.remaining);
}

/** Próximos `count` dias a partir de hoje, cada um com quantas contas vencem nele. */
export function weekStrip(bills, now = new Date(), count = 7) {
  const items = agendaItems(bills, now);
  return Array.from({ length: count }, (_, offset) => {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    const iso = toISODay(date);
    return { iso, date, count: items.filter((item) => item.bill.dueDate === iso).length };
  });
}

/** Anel do mês: pago, vencido e a pagar (valores) e as frações para desenhar. */
export function monthRing(snapshot, bills, now = new Date()) {
  const paid = Math.max(0, snapshot.paidInMonth ?? 0);
  const overdue = agendaItems(bills, now)
    .filter((item) => item.tone === "overdue")
    .reduce((sum, item) => sum + item.remaining, 0);
  const remaining = Math.max(0, (snapshot.billsRemaining ?? 0) - overdue);
  const total = paid + overdue + remaining;
  const share = (value) => (total > 0 ? value / total : 0);
  return {
    paid,
    overdue,
    remaining,
    total,
    owed: overdue + remaining,
    paidShare: share(paid),
    overdueShare: share(overdue),
    percentPaid: total > 0 ? Math.round((paid / total) * 100) : 0,
  };
}

const partOfDay = (now) => {
  const hour = now.getHours();
  return hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
};

/** Recado do Secretário no topo da Início: uma frase com o que importa hoje. */
export function dailyBrief(bills, now = new Date()) {
  const items = agendaItems(bills, now);
  const overdue = items.filter((item) => item.tone === "overdue");
  const today = items.filter((item) => item.days === 0);
  const parts = [];
  if (overdue.length === 1) parts.push({ text: `${overdue[0].bill.creditor} está atrasada`, danger: true });
  else if (overdue.length > 1) parts.push({ text: `${overdue.length} contas atrasadas (${brl(overdue.reduce((s, i) => s + i.remaining, 0))})`, danger: true });
  if (today.length === 1) parts.push({ text: `hoje vence ${today[0].bill.creditor}`, danger: false });
  else if (today.length > 1) parts.push({ text: `hoje vencem ${today.length} contas`, danger: false });
  if (!parts.length) {
    const next = items[0];
    parts.push({
      text: next ? `nada vence hoje. A próxima é ${next.bill.creditor}, em ${next.days} dia(s)` : "tudo em dia, nenhuma conta em aberto",
      danger: false,
    });
  }
  return { greeting: partOfDay(now), parts, urgent: overdue.length + today.length };
}
