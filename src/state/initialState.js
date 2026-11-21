/**
 * Estado inicial e hidratação.
 *
 * Fica fora do provider porque não é componente: assim o Fast Refresh não
 * recarrega a árvore inteira quando um normalizador muda.
 */
import manifesto from "../data/manifesto.json";
import { currentMonthKey, round2, toISODay, uid } from "../lib/format.js";

export const STATE_VERSION = 3;

const pad = (n) => String(n).padStart(2, "0");

/** Timestamp local sem fuso: "2026-11-17T10:15:00". */
export function localStamp(date) {
  return `${toISODay(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

/** "Hoje, 10:15" / "Ontem, 18:40" -> timestamp local relativo a hoje. */
function seedDate(label) {
  const now = new Date();
  const [, time = "12:00"] = String(label).split(",");
  const [hours, minutes] = time.trim().split(":").map(Number);
  const base = /ontem/i.test(String(label)) ? new Date(now.getTime() - 86_400_000) : new Date(now);
  base.setHours(Number.isFinite(hours) ? hours : 12, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return localStamp(base);
}

export function normalizeBill(bill) {
  const total = round2(bill.totalAmount ?? bill.amount ?? 0);
  const paid = round2(bill.paidAmount ?? (bill.status === "paid" ? total : 0));
  return {
    id: bill.id ?? uid("bill"),
    creditor: bill.creditor ?? "Boleto sem nome",
    category: bill.category ?? "Despesas Extras",
    subcategory: bill.subcategory ?? "Outros",
    totalAmount: total,
    paidAmount: Math.min(paid, total),
    dueDate: String(bill.dueDate ?? toISODay()).slice(0, 10),
    alertSchedule: bill.alertSchedule ?? [
      "10 dias antes",
      "7 dias antes",
      "1 dia antes",
      "No vencimento (08:30)",
    ],
    notes: bill.notes ?? "",
    alertsSent: bill.alertsSent ?? {},
  };
}

export function normalizeExpense(expense) {
  return {
    id: expense.id ?? uid("exp"),
    description: expense.description ?? "Lançamento",
    amount: round2(expense.amount ?? 0),
    category: expense.category ?? "Despesas Extras",
    subcategory: expense.subcategory ?? "Outros",
    cardId: expense.cardId ?? null,
    cardName: expense.cardName ?? null,
    date: expense.date ? localStamp(new Date(expense.date)) : localStamp(new Date()),
  };
}

export function normalizeCard(card) {
  return {
    id: card.id ?? uid("card"),
    name: card.name ?? "Novo cartão",
    bank: card.bank ?? "",
    limit: round2(card.limit ?? 0),
    used: round2(card.used ?? 0),
    closingDay: Number(card.closingDay) || 1,
    dueDay: Number(card.dueDay) || 10,
  };
}

export function createInitialState({ seeded = true } = {}) {
  const { initialData } = manifesto;
  return {
    version: STATE_VERSION,
    categories: initialData.categories,
    cards: seeded ? initialData.cards.map(normalizeCard) : [],
    bills: seeded ? initialData.bills.map((bill) => normalizeBill({ ...bill, alertsSent: {} })) : [],
    expenses: seeded
      ? initialData.expenses.map((expense) => normalizeExpense({ ...expense, date: seedDate(expense.date) }))
      : [],
    settings: {
      income: 0,
      privacyMode: false,
      alertsEnabled: true,
      activeMonth: currentMonthKey(),
      budgets: {},
      seededOn: toISODay(),
    },
  };
}

/** Reidrata o que veio do storage/nuvem, completando campos novos. */
export function hydrate(raw) {
  if (!raw || typeof raw !== "object") return null;
  const base = createInitialState();
  return {
    version: STATE_VERSION,
    categories: raw.categories && typeof raw.categories === "object" ? raw.categories : base.categories,
    cards: Array.isArray(raw.cards) ? raw.cards.map(normalizeCard) : base.cards,
    bills: Array.isArray(raw.bills) ? raw.bills.map(normalizeBill) : base.bills,
    expenses: Array.isArray(raw.expenses) ? raw.expenses.map(normalizeExpense) : base.expenses,
    settings: {
      ...base.settings,
      ...(raw.settings ?? {}),
      budgets: { ...(raw.settings?.budgets ?? {}) },
      activeMonth: raw.settings?.activeMonth ?? base.settings.activeMonth,
    },
  };
}
