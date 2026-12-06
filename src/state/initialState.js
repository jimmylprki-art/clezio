/**
 * Estado inicial e hidratação.
 *
 * Fica fora do provider porque não é componente: assim o Fast Refresh não
 * recarrega a árvore inteira quando um normalizador muda.
 */
import manifesto from "../data/manifesto.json";
import { currentMonthKey, parseDay, round2, toISODay, uid } from "../lib/format.js";
import { TEAM_CATEGORY, TEAM_SUBCATEGORIES, dueRecurringPayments, normalizePerson, teamPaymentBill } from "../lib/team.js";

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
    payeeId: bill.payeeId ?? null,
    paymentMethod: bill.paymentMethod ?? null,
    payments: Array.isArray(bill.payments) ? bill.payments : [],
  };
}

/**
 * "2026-12-04" sozinho é lido pelo `new Date` como meia-noite UTC, que no
 * Brasil cai no dia anterior. Data sem hora vira meio-dia local.
 */
function expenseDate(value) {
  if (!value) return localStamp(new Date());
  if (value instanceof Date) return localStamp(value);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return localStamp(parseDay(text));
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? localStamp(new Date()) : localStamp(parsed);
}

const dayOfMonth = (value, fallback) => {
  const day = Math.round(Number(value));
  return day >= 1 && day <= 31 ? day : fallback;
};

export function normalizeExpense(expense) {
  return {
    id: expense.id ?? uid("exp"),
    description: expense.description ?? "Lançamento",
    amount: round2(expense.amount ?? 0),
    category: expense.category ?? "Despesas Extras",
    subcategory: expense.subcategory ?? "Outros",
    cardId: expense.cardId ?? null,
    cardName: expense.cardName ?? null,
    date: expenseDate(expense.date),
  };
}

export function normalizeCard(card) {
  return {
    id: card.id ?? uid("card"),
    name: card.name ?? "Novo cartão",
    bank: card.bank ?? "",
    limit: round2(card.limit ?? 0),
    used: round2(card.used ?? 0),
    closingDay: dayOfMonth(card.closingDay, 1),
    dueDay: dayOfMonth(card.dueDay, 10),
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
    people: [],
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
    // Categorias novas do app (ex.: Equipe) entram em estados já salvos.
    categories:
      raw.categories && typeof raw.categories === "object"
        ? { ...raw.categories, [TEAM_CATEGORY]: raw.categories[TEAM_CATEGORY] ?? Object.values(TEAM_SUBCATEGORIES) }
        : base.categories,
    cards: Array.isArray(raw.cards) ? raw.cards.map(normalizeCard) : base.cards,
    bills: Array.isArray(raw.bills) ? raw.bills.map(normalizeBill) : base.bills,
    expenses: Array.isArray(raw.expenses) ? raw.expenses.map(normalizeExpense) : base.expenses,
    people: Array.isArray(raw.people) ? raw.people.map((person) => normalizePerson(person)) : [],
    settings: {
      ...base.settings,
      ...(raw.settings ?? {}),
      budgets: { ...(raw.settings?.budgets ?? {}) },
      activeMonth: raw.settings?.activeMonth ?? base.settings.activeMonth,
    },
  };
}

/**
 * Cria os pagamentos recorrentes que já deveriam existir e marca cada
 * vencimento como gerado na pessoa. Devolve o mesmo objeto quando não há nada
 * a criar — o provider usa isso para não regravar o estado à toa.
 */
export function applyRecurring(state, now = new Date()) {
  const due = dueRecurringPayments(state.people ?? [], now);
  if (!due.length) return state;
  const byPerson = new Map(state.people.map((person) => [person.id, person]));
  const bills = due.map((item) =>
    normalizeBill({
      ...teamPaymentBill(byPerson.get(item.personId), item),
      id: uid("bill"),
      paidAmount: 0,
      alertsSent: {},
    }),
  );
  // Datas além da janela de 60 dias nunca voltam a ser geradas: não precisa
  // guardá-las (uma diária acumularia centenas por ano).
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 61);
  const keepFrom = toISODay(horizon);
  const people = state.people.map((person) => {
    const dates = due.filter((item) => item.personId === person.id).map((item) => item.dueDate);
    if (!dates.length) return person;
    return { ...person, generatedDates: [...person.generatedDates.filter((d) => d >= keepFrom), ...dates] };
  });
  return { ...state, people, bills: [...bills, ...state.bills] };
}
