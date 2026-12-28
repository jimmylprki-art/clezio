/**
 * Regras de negócio: boletos com baixa parcial, limites de cartão, otimizador
 * de cartão e o termômetro 50/30/20.
 *
 * As funções aqui são puras: recebem estado e devolvem números. Nada de efeito
 * colateral, nada de acesso a storage — é o que permite testar a matemática
 * sem montar a interface.
 */
import manifesto from "../data/manifesto.json";
import { brl, clamp01, daysUntil, monthKeyOf, parseDay, round2, toISODay, toNumber } from "./format.js";

export { manifesto };

export const CATEGORY_TREE = manifesto.initialData.categories;
export const CATEGORY_NAMES = Object.keys(CATEGORY_TREE);

export const CATEGORY_COLORS = {
  Moradia: "#2563eb",
  Alimentação: "#0ea5e9",
  Transporte: "#7c3aed",
  Saúde: "#059669",
  Lazer: "#db2777",
  "Cartão de Crédito": "#dc2626",
  "Despesas Extras": "#d97706",
  Equipe: "#0f766e",
  Fornecedores: "#7c3aed",
};

export const colorForCategory = (name) => CATEGORY_COLORS[name] ?? "#64748b";

/** Escada de alarmes do manifesto, em dias antes do vencimento. */
export const ALERT_STEPS = [10, 7, 1, 0];

export const ALERT_LABELS = {
  10: "10 dias antes",
  7: "7 dias antes",
  1: "1 dia antes",
  0: "No vencimento",
};

export const ESSENTIAL_CATEGORIES = new Set(["Moradia", "Alimentação", "Transporte", "Saúde", "Equipe", "Fornecedores"]);
export const WANT_CATEGORIES = new Set(["Lazer", "Despesas Extras"]);
export const DEBT_CATEGORY = "Cartão de Crédito";

export const BUCKET_TARGETS = {
  essentials: 0.5,
  wants: 0.3,
  savings: 0.2,
};

/* ------------------------------------------------------------------ boletos */

export function billTotal(bill) {
  return toNumber(bill.totalAmount);
}

export function billPaid(bill) {
  return toNumber(bill.paidAmount);
}

export function billRemaining(bill) {
  return Math.max(0, round2(billTotal(bill) - billPaid(bill)));
}

/**
 * O status é sempre derivado dos valores, nunca lido do JSON: uma baixa parcial
 * muda o status na hora e o "despertador" só desliga quando o saldo zera.
 */
export function billStatus(bill) {
  const total = billTotal(bill);
  const paid = billPaid(bill);
  if (paid <= 0) return "pending";
  if (paid >= total - 0.005) return "paid";
  return "partial";
}

export const BILL_STATUS_LABELS = {
  pending: "Pendente",
  partial: "Baixa parcial",
  paid: "Quitado",
};

export function billProgress(bill) {
  const total = billTotal(bill);
  return total > 0 ? clamp01(billPaid(bill) / total) : 0;
}

export function isBillSettled(bill) {
  return billRemaining(bill) <= 0.005;
}

/** Boletos do mês escolhido, ordenados pelo vencimento. */
const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Baixa (parcial ou total) com registro no histórico `payments`. Nunca paga
 * além do saldo: o que excede é ignorado, e o histórico guarda o valor real.
 */
export function applyPayment(bill, amount, date = new Date(), extra = {}) {
  const value = Math.min(Math.abs(toNumber(amount)), billRemaining(bill));
  if (!(value > 0)) return bill;
  const stamp = `${toISODay(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:00`;
  return {
    ...bill,
    paidAmount: round2(Math.min(billTotal(bill), billPaid(bill) + value)),
    // Boleto com baixa anterior ao histórico: o valor já pago entra sem data,
    // para o histórico continuar somando o total pago.
    payments: [
      ...(Array.isArray(bill.payments) && bill.payments.length
        ? bill.payments
        : billPaid(bill) > 0
          ? [{ date: null, amount: round2(billPaid(bill)) }]
          : []),
      {
        date: stamp,
        amount: round2(value),
        ...(extra.receiptId ? { receiptId: String(extra.receiptId) } : {}),
        ...(extra.paidWith ? { paidWith: String(extra.paidWith).trim().slice(0, 40) } : {}),
        ...(extra.receiptKey ? { receiptKey: String(extra.receiptKey) } : {}),
        ...(extra.noReceipt ? { noReceipt: String(extra.noReceipt).trim().slice(0, 200) } : {}),
        ...(extra.receiptAmount > 0 ? { receiptAmount: round2(extra.receiptAmount) } : {}),
      },
    ],
  };
}

/** A fatura do cartão no formato de um boleto, para usar a mesma tela de baixa. */
export const cardAsBill = (card) => ({ id: card.id, creditor: card.name, totalAmount: card.used, paidAmount: 0, payments: [] });

/** Pagar a fatura devolve o limite: o "usado" cai pelo valor pago, nunca abaixo de zero. */
export function applyCardPayment(card, amount, date = new Date(), extra = {}) {
  const paid = applyPayment(cardAsBill(card), amount, date, extra);
  if (!paid.payments.length) return card;
  return { ...card, used: billRemaining(paid), payments: [...(card.payments ?? []), ...paid.payments] };
}

/** Baixas de um boleto. Boleto pago antes do histórico vira uma entrada sem data. */
export function paymentHistory(bill) {
  if (Array.isArray(bill.payments) && bill.payments.length) return bill.payments;
  const paid = round2(billPaid(bill));
  return paid > 0 ? [{ date: null, amount: paid }] : [];
}

/**
 * Quanto foi pago dentro do mês, pela data de cada baixa — inclusive baixas de
 * boletos de outros meses. Baixa sem data (anterior ao histórico) conta no mês
 * do vencimento.
 */
export function paidInMonthOf(bills, monthKey) {
  let total = 0;
  for (const bill of bills) {
    for (const payment of paymentHistory(bill)) {
      if (monthKeyOf(payment.date ?? bill.dueDate) === monthKey) total += toNumber(payment.amount);
    }
  }
  return round2(total);
}

export function billsForMonth(bills, monthKey) {
  return bills
    .filter((bill) => monthKeyOf(bill.dueDate) === monthKey)
    .sort((a, b) => parseDay(a.dueDate) - parseDay(b.dueDate));
}

export function expensesForMonth(expenses, monthKey) {
  return expenses
    .filter((expense) => monthKeyOf(expense.date) === monthKey)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

/**
 * Boletos vencidos de meses anteriores que ainda têm saldo. Entram no mês
 * atual (e nos seguintes) porque a dívida continua: sem isso, um boleto de
 * novembro em atraso some do "falta pagar" de dezembro. Meses passados
 * mostram só o próprio histórico.
 */
export function carriedOverBills(bills, monthKey, now = new Date()) {
  if (monthKey < monthKeyOf(toISODay(now))) return [];
  return bills
    .filter(
      (bill) =>
        monthKeyOf(bill.dueDate) < monthKey &&
        !isBillSettled(bill) &&
        daysUntil(bill.dueDate, now) < 0,
    )
    .sort((a, b) => parseDay(a.dueDate) - parseDay(b.dueDate));
}

export function monthSnapshot(state, monthKey, now = new Date()) {
  const ownBills = billsForMonth(state.bills, monthKey);
  const carried = carriedOverBills(state.bills, monthKey, now);
  // atrasados primeiro: são os que pedem ação
  const bills = [...carried, ...ownBills];
  const expenses = expensesForMonth(state.expenses, monthKey);

  const billsTotal = bills.reduce((sum, bill) => sum + billTotal(bill), 0);
  const billsPaid = bills.reduce((sum, bill) => sum + Math.min(billPaid(bill), billTotal(bill)), 0);
  const billsRemaining = bills.reduce((sum, bill) => sum + billRemaining(bill), 0);
  const expensesTotal = expenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);

  const open = bills.filter((bill) => !isBillSettled(bill));
  const overdue = open.filter((bill) => daysUntil(bill.dueDate, now) < 0);

  return {
    monthKey,
    bills,
    ownBills,
    carriedOver: carried,
    carriedOverRemaining: round2(carried.reduce((sum, bill) => sum + billRemaining(bill), 0)),
    expenses,
    billsTotal: round2(billsTotal),
    billsPaid: round2(billsPaid),
    paidInMonth: paidInMonthOf(state.bills, monthKey),
    billsRemaining: round2(billsRemaining),
    expensesTotal: round2(expensesTotal),
    openBills: open,
    overdueCount: overdue.length,
    openCount: open.length,
    nextBill: open.find((bill) => daysUntil(bill.dueDate, now) >= 0) ?? null,
  };
}

/* ---------------------------------------------------------------- categorias */

export function expensesByCategory(expenses) {
  const map = new Map();
  for (const expense of expenses) {
    const category = expense.category || "Despesas Extras";
    const subcategory = expense.subcategory || "Outros";
    if (!map.has(category)) {
      map.set(category, { category, total: 0, count: 0, subcategories: new Map() });
    }
    const entry = map.get(category);
    entry.total += toNumber(expense.amount);
    entry.count += 1;
    entry.subcategories.set(
      subcategory,
      (entry.subcategories.get(subcategory) ?? 0) + toNumber(expense.amount),
    );
  }
  return [...map.values()]
    .map((entry) => ({
      ...entry,
      subcategories: [...entry.subcategories.entries()]
        .map(([name, total]) => ({ name, total }))
        .sort((a, b) => b.total - a.total),
    }))
    .sort((a, b) => b.total - a.total);
}

/** Boletos também são gasto: as categorias somam despesas + boletos do mês. */
export function spendingByCategory(snapshot) {
  const merged = new Map();

  const push = (category, subcategory, amount) => {
    const key = category || "Despesas Extras";
    if (!merged.has(key)) {
      merged.set(key, { category: key, total: 0, fromExpenses: 0, fromBills: 0, subcategories: new Map() });
    }
    const entry = merged.get(key);
    entry.total += amount;
    entry.subcategories.set(
      subcategory || "Outros",
      (entry.subcategories.get(subcategory || "Outros") ?? 0) + amount,
    );
  };

  for (const expense of snapshot.expenses) {
    const amount = toNumber(expense.amount);
    push(expense.category, expense.subcategory, amount);
    merged.get(expense.category || "Despesas Extras").fromExpenses += amount;
  }

  for (const bill of snapshot.ownBills ?? snapshot.bills) {
    const amount = billPaid(bill);
    if (amount <= 0) continue;
    push(bill.category, bill.subcategory, amount);
    merged.get(bill.category || "Despesas Extras").fromBills += amount;
  }

  return [...merged.values()]
    .map((entry) => ({
      ...entry,
      total: round2(entry.total),
      subcategories: [...entry.subcategories.entries()]
        .map(([name, total]) => ({ name, total: round2(total) }))
        .sort((a, b) => b.total - a.total),
    }))
    .sort((a, b) => b.total - a.total);
}

export function budgetBuckets(snapshot, income) {
  const byCategory = new Map();
  for (const entry of spendingByCategory(snapshot)) byCategory.set(entry.category, entry.total);

  let essentials = 0;
  let wants = 0;
  let debt = 0;

  for (const [category, total] of byCategory) {
    if (ESSENTIAL_CATEGORIES.has(category)) essentials += total;
    else if (WANT_CATEGORIES.has(category)) wants += total;
    else if (category === DEBT_CATEGORY) debt += total;
    else wants += total;
  }

  const incomeValue = toNumber(income);
  const savings = Math.max(0, incomeValue - essentials - wants - debt);

  return {
    income: incomeValue,
    essentials: round2(essentials),
    wants: round2(wants),
    debt: round2(debt),
    savings: round2(savings),
    hasIncome: incomeValue > 0,
    buckets: [
      {
        key: "essentials",
        label: "Essenciais",
        amount: round2(essentials),
        target: BUCKET_TARGETS.essentials,
        color: "#2563eb",
        hint: "Moradia, alimentação, transporte e saúde",
      },
      {
        key: "wants",
        label: "Desejos",
        amount: round2(wants),
        target: BUCKET_TARGETS.wants,
        color: "#0ea5e9",
        hint: "Lazer, assinaturas e extras",
      },
      {
        key: "savings",
        label: "Sobra / investir",
        amount: round2(savings),
        target: BUCKET_TARGETS.savings,
        color: "#059669",
        hint: "O que sobra para guardar ou investir",
      },
    ],
  };
}

/* -------------------------------------------------------- decisão de compra */

/**
 * "Cabe comprar?" — a pergunta que os concorrentes de topo vendem.
 *
 * Regra auditável, em ordem:
 *   1. compromissos do mês (gastos já lançados + saldo em aberto dos boletos)
 *      + a compra não podem superar a renda;
 *   2. se houver meta (budget) para a categoria, o gasto da categoria + a
 *      compra não podem superar a meta.
 *
 * Sem renda informada, não inventa resposta: devolve `fits: true` com aviso,
 * para não bloquear o uso, mas deixa claro que a avaliação é cega.
 */
export function canIBuy(amount, snapshot, income, category = null, budgets = {}) {
  const value = toNumber(amount);
  const inc = toNumber(income);
  const committed = round2(toNumber(snapshot?.expensesTotal) + toNumber(snapshot?.billsRemaining));
  const available = inc > 0 ? round2(inc - committed) : null;
  const projected = round2(committed + value);

  const fitsIncome = inc <= 0 ? true : projected <= inc + 0.005;
  const shortfall = fitsIncome ? 0 : round2(projected - inc);

  let budgetOk = true;
  let budgetRemaining = null;
  if (category && budgets && toNumber(budgets[category]) > 0) {
    const spent = spendingByCategory(snapshot).find((entry) => entry.category === category)?.total ?? 0;
    budgetRemaining = round2(toNumber(budgets[category]) - spent);
    budgetOk = spent + value <= toNumber(budgets[category]) + 0.005;
  }

  const fits = fitsIncome && budgetOk;

  let reason;
  if (inc <= 0) {
    reason = "Sem renda informada — preencha o termômetro 50/30/20 para avaliar com segurança.";
  } else if (!fitsIncome) {
    reason = `Não cabe: compromissos projetados ${brl(projected)} superam a renda ${brl(inc)} (faltam ${brl(shortfall)}).`;
  } else if (!budgetOk) {
    reason = `Cabe na renda, mas a meta da categoria ${category} (${brl(budgets[category])}) seria ultrapassada.`;
  } else {
    const leftAfter = round2((available ?? 0) - value);
    reason = `Cabe: sobram ${brl(leftAfter >= 0 ? leftAfter : 0)} depois da compra (disponível ${brl(available)}).`;
  }

  return { fits, available, shortfall, committed, projected, budgetOk, budgetRemaining, reason };
}

/* ------------------------------------------------------------------ cartões */

export function cardAvailable(card) {
  return Math.max(0, round2(toNumber(card.limit) - toNumber(card.used)));
}

export function cardUtilization(card) {
  const limit = toNumber(card.limit);
  return limit > 0 ? clamp01(toNumber(card.used) / limit) : 0;
}

/**
 * Dias até o próximo "dia N" do mês. Dia 31 em mês de 30 dias (ou 29/30/31
 * em fevereiro) vira o último dia do mês, como fazem os bancos — sem isso o
 * `new Date` transborda para o mês seguinte e o prazo sai errado.
 */
function daysUntilDayOfMonth(day, from) {
  const wanted = Math.round(toNumber(day));
  if (!wanted) return 0;
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
  const occurrence = (offset) => {
    const lastDay = new Date(from.getFullYear(), from.getMonth() + offset + 1, 0).getDate();
    return new Date(from.getFullYear(), from.getMonth() + offset, Math.min(wanted, lastDay), 12);
  };
  let target = occurrence(0);
  if (target < today) target = occurrence(1);
  return Math.round((target - today) / 86_400_000);
}

export function daysUntilClosing(card, from = new Date()) {
  return daysUntilDayOfMonth(card.closingDay, from);
}

export function daysUntilDue(card, from = new Date()) {
  return daysUntilDayOfMonth(card.dueDay, from);
}

/**
 * Motor de decisão do "Melhor Cartão".
 *
 * Ordem de prioridade (explícita, para o usuário conferir a recomendação):
 *  1. o cartão precisa ter limite disponível para a compra;
 *  2. menor utilização resultante do limite (preserva o score e evita o rotativo);
 *  3. maior prazo até o fechamento (mais tempo para diluir no orçamento);
 *  4. maior limite disponível.
 */
export function recommendCard(cards, amount, from = new Date()) {
  const value = toNumber(amount);
  const usable = cards
    .map((card) => ({
      card,
      available: cardAvailable(card),
      utilizationNow: cardUtilization(card),
      utilizationAfter:
        toNumber(card.limit) > 0 ? (toNumber(card.used) + value) / toNumber(card.limit) : 1,
      closing: daysUntilClosing(card, from),
      due: daysUntilDue(card, from),
    }))
    .filter((entry) => value <= 0 || entry.available >= value)
    .sort(
      (a, b) =>
        a.utilizationAfter - b.utilizationAfter ||
        b.closing - a.closing ||
        b.available - a.available,
    );

  if (!usable.length) {
    const best = cards
      .map((card) => ({ card, available: cardAvailable(card) }))
      .sort((a, b) => b.available - a.available)[0];
    return {
      best: null,
      ranked: [],
      fits: false,
      reason: best
        ? `Nenhum cartão tem ${value > 0 ? "limite disponível para essa compra" : "limite livre"}. O maior saldo é o ${best.card.name}, com ${brl(best.available)} disponíveis.`
        : "Cadastre um cartão para receber a recomendação.",
    };
  }

  const [top] = usable;
  const reason = value > 0
    ? `${top.card.name} é a melhor escolha: fica com ${Math.round(top.utilizationAfter * 100)}% do limite usado (contra ${Math.round(top.utilizationNow * 100)}% hoje) e fecha em ${top.closing} ${top.closing === 1 ? "dia" : "dias"}.`
    : `${top.card.name} é o cartão com mais folga: ${Math.round(top.utilizationNow * 100)}% do limite usado e ${top.closing} ${top.closing === 1 ? "dia" : "dias"} até o fechamento.`;

  return { best: top.card, ranked: usable, fits: true, reason };
}

/* ---------------------------------------------------------------- resumo geral */

export function portfolioTotals(state) {
  const limit = state.cards.reduce((sum, card) => sum + toNumber(card.limit), 0);
  const used = state.cards.reduce((sum, card) => sum + toNumber(card.used), 0);
  return { limit, used, available: Math.max(0, limit - used), utilization: limit > 0 ? used / limit : 0 };
}
