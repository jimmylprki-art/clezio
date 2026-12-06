/**
 * Equipe: funcionários e freelancers pagos por Pix.
 *
 * O app só registra — não envia Pix. Cada pagamento é um boleto da categoria
 * "Equipe" com `payeeId`, então status, atraso, baixa parcial e alarmes vêm
 * de graça de `finance.js` e `alarm.js`. Aqui ficam só as regras próprias da
 * equipe: cadastro, recorrência e os resumos por pessoa.
 */
import { billRemaining, isBillSettled } from "./finance.js";
import { daysUntil, monthKeyOf, monthLabel, parseDay, parseMoney, round2, toISODay, uid } from "./format.js";

export const TEAM_CATEGORY = "Equipe";
export const TEAM_SUBCATEGORIES = { employee: "Funcionários", freelancer: "Freelancers" };
export const PERSON_KINDS = [
  { id: "employee", label: "Funcionário" },
  { id: "freelancer", label: "Freelancer" },
];

export const PIX_KEY_TYPES = [
  { id: "cpf", label: "CPF" },
  { id: "cnpj", label: "CNPJ" },
  { id: "email", label: "E-mail" },
  { id: "phone", label: "Telefone" },
  { id: "random", label: "Chave aleatória" },
];

export const FREQUENCIES = [
  { id: "monthly", label: "Mensal" },
  { id: "weekly", label: "Semanal" },
  { id: "daily", label: "Diária" },
];

/** 0 = domingo, como `Date#getDay`. */
export const WEEKDAYS = [
  { id: 0, short: "dom", long: "domingo" },
  { id: 1, short: "seg", long: "segunda" },
  { id: 2, short: "ter", long: "terça" },
  { id: 3, short: "qua", long: "quarta" },
  { id: 4, short: "qui", long: "quinta" },
  { id: 5, short: "sex", long: "sexta" },
  { id: 6, short: "sáb", long: "sábado" },
];

/** Dias de antecedência para criar o próximo pagamento (cobre o 1º alarme). */
const LEAD_DAYS = { monthly: 10, weekly: 7, daily: 1 };
const LOOKBACK_DAYS = 60;

const intIn = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

export function normalizePerson(raw = {}, now = new Date()) {
  const kind = PERSON_KINDS.some((k) => k.id === raw.kind) ? raw.kind : "employee";
  const frequency = FREQUENCIES.some((f) => f.id === raw.frequency) ? raw.frequency : "monthly";
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : [1, 2, 3, 4, 5];
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.startDate ?? "")) ? raw.startDate : toISODay(now);

  return {
    id: raw.id ?? uid("person"),
    name: String(raw.name ?? "").trim() || "Sem nome",
    kind,
    role: String(raw.role ?? "").trim(),
    pixKeyType: PIX_KEY_TYPES.some((t) => t.id === raw.pixKeyType) ? raw.pixKeyType : "cpf",
    pixKey: String(raw.pixKey ?? "").trim(),
    document: String(raw.document ?? "").trim(),
    phone: String(raw.phone ?? "").trim(),
    agreedAmount: round2(Math.max(0, parseMoney(raw.agreedAmount) ?? 0)),
    notes: String(raw.notes ?? "").trim(),
    active: raw.active !== false,
    recurring: Boolean(raw.recurring),
    frequency,
    paymentDay: intIn(raw.paymentDay, 1, 31, 5),
    weekday: intIn(raw.weekday, 0, 6, 5),
    weekdays,
    startDate,
    generatedDates: Array.isArray(raw.generatedDates) ? raw.generatedDates.map(String) : [],
  };
}

export function recurrenceLabel(person) {
  if (!person?.recurring) return null;
  if (person.frequency === "weekly") {
    const day = WEEKDAYS[person.weekday ?? 5];
    return `${day.id === 0 || day.id === 6 ? "Todo" : "Toda"} ${day.long}`;
  }
  if (person.frequency === "daily") {
    const days = [...(person.weekdays ?? [])].sort();
    if (days.length === 7) return "Diária todos os dias";
    if (days.join() === "1,2,3,4,5") return "Diária seg–sex";
    if (days.join() === "1,2,3,4,5,6") return "Diária seg–sáb";
    return `Diária ${days.map((d) => WEEKDAYS[d].short).join(", ")}`;
  }
  return `Todo dia ${person.paymentDay}`;
}

/* -------------------------------------------------------------- recorrência */

function matchesRule(person, date) {
  if (person.frequency === "weekly") return date.getDay() === person.weekday;
  if (person.frequency === "daily") return person.weekdays.includes(date.getDay());
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return date.getDate() === Math.min(person.paymentDay, lastDay);
}

function describe(person, iso) {
  const [, m, d] = iso.split("-");
  if (person.frequency === "weekly") return `Semana de ${d}/${m}`;
  if (person.frequency === "daily") return `Diária ${d}/${m}`;
  return `Pagamento ${monthLabel(monthKeyOf(iso)).replace(" de ", "/")}`;
}

/**
 * Pagamentos recorrentes que já deveriam existir: do cadastro (no máximo 60
 * dias atrás) até hoje + antecedência. Cada vencimento sai uma vez só.
 */
export function dueRecurringPayments(people, now = new Date()) {
  const today = parseDay(toISODay(now));
  const result = [];
  for (const person of people ?? []) {
    if (!person.active || !person.recurring || !(person.agreedAmount > 0)) continue;
    const start = parseDay(person.startDate);
    const floor = new Date(today);
    floor.setDate(floor.getDate() - LOOKBACK_DAYS);
    const cursor = new Date(Math.max(start, floor));
    const end = new Date(today);
    end.setDate(end.getDate() + (LEAD_DAYS[person.frequency] ?? 10));
    const generated = new Set(person.generatedDates);

    for (; cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
      if (!matchesRule(person, cursor)) continue;
      const iso = toISODay(cursor);
      if (generated.has(iso)) continue;
      result.push({ personId: person.id, dueDate: iso, amount: person.agreedAmount, description: describe(person, iso) });
    }
  }
  return result;
}

/* ---------------------------------------------------------------- resumos */

/** Baixas de um boleto. Boleto pago antes do histórico vira uma entrada sem data. */
export function paymentHistory(bill) {
  if (Array.isArray(bill.payments) && bill.payments.length) return bill.payments;
  const paid = round2(bill.paidAmount);
  return paid > 0 ? [{ date: null, amount: paid }] : [];
}

/** Pagamento da equipe: categoria Equipe ou vínculo com uma pessoa. Única definição do app. */
export const isTeamBill = (bill) => bill.category === TEAM_CATEGORY || Boolean(bill.payeeId);

function paidInMonthOf(bills, monthKey) {
  let total = 0;
  for (const bill of bills) {
    for (const payment of paymentHistory(bill)) {
      const when = payment.date ?? bill.dueDate;
      if (monthKeyOf(when) === monthKey) total += payment.amount;
    }
  }
  return round2(total);
}

function pendingOf(bills, now) {
  const open = bills.filter((bill) => !isBillSettled(bill));
  return {
    pending: round2(open.reduce((sum, bill) => sum + billRemaining(bill), 0)),
    overdue: open.filter((bill) => daysUntil(bill.dueDate, now) < 0).length,
  };
}

export function personSummary(person, bills, monthKey, now = new Date()) {
  const own = bills
    .filter((bill) => bill.payeeId === person.id)
    .sort((a, b) => parseDay(b.dueDate) - parseDay(a.dueDate));
  return { ...pendingOf(own, now), paidInMonth: paidInMonthOf(own, monthKey), bills: own };
}

export function teamTotals(people, bills, monthKey, now = new Date()) {
  const team = bills.filter(isTeamBill);
  // Conta quem tem Pix pendente, inclusive pessoas já removidas do cadastro.
  const pendingPeople = new Set(
    team.filter((bill) => !isBillSettled(bill)).map((bill) => bill.payeeId ?? `nome:${bill.creditor}`),
  ).size;
  return { ...pendingOf(team, now), paidInMonth: paidInMonthOf(team, monthKey), pendingPeople };
}

/** Campos do boleto que representa um pagamento à pessoa (sem id). */
export function teamPaymentBill(person, { amount, dueDate, description }) {
  return {
    creditor: person.name,
    category: TEAM_CATEGORY,
    subcategory: TEAM_SUBCATEGORIES[person.kind] ?? TEAM_SUBCATEGORIES.employee,
    totalAmount: round2(Math.max(0, parseMoney(amount) ?? 0)),
    dueDate,
    notes: String(description ?? "").trim(),
    payeeId: person.id,
    paymentMethod: "pix",
  };
}

/** Frequência ou dia da regra mudou (dia do mês, dia da semana ou dias trabalhados). */
export function ruleChanged(before, after) {
  const days = (list) => [...(list ?? [])].map(Number).sort().join();
  return (
    (after.frequency ?? "monthly") !== (before.frequency ?? "monthly") ||
    Number(after.paymentDay) !== Number(before.paymentDay) ||
    Number(after.weekday) !== Number(before.weekday) ||
    days(after.weekdays) !== days(before.weekdays)
  );
}

/**
 * Pagamentos automáticos futuros e ainda não pagos de uma pessoa saem quando
 * a regra muda ou a pessoa é pausada — senão o alarme do dia antigo segue
 * tocando e a regra nova cria um segundo pagamento no mesmo período.
 */
export function pruneFutureAutoPayments(bills, personId, now = new Date()) {
  const today = toISODay(now);
  return bills.filter(
    (bill) =>
      !(bill.payeeId === personId && bill.autoGenerated && bill.dueDate > today && !(Number(bill.paidAmount) > 0)),
  );
}

/**
 * Aplica a edição do cadastro. Ligar a recorrência, reativar ou mudar a regra (frequência ou dia)
 * recomeça a contagem de hoje: sem isso, quem foi cadastrado em outubro e
 * virou "diária" em dezembro ganharia 60 dias de diárias retroativas.
 */
export function mergePerson(person, patch, now = new Date()) {
  const merged = { ...person, ...patch, id: person.id, generatedDates: person.generatedDates, startDate: person.startDate };
  const turnedOn =
    (!person.recurring && Boolean(merged.recurring)) || (person.active === false && merged.active !== false);
  const changed = ruleChanged(person, merged);
  if (merged.recurring && (turnedOn || changed)) merged.startDate = toISODay(now);
  return normalizePerson(merged, now);
}
