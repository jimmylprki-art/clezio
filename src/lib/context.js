/**
 * Contexto financeiro enviado para a IA.
 *
 * A IA nunca recebe o estado bruto: recebe um recorte pequeno, com datas em
 * ISO e valores já calculados. Isso mantém o prompt curto, evita que o modelo
 * "recalcule" errado e reduz o que sai do dispositivo.
 */
import { billRemaining, billStatus, cardAvailable } from "./finance.js";
import { upcomingEvents } from "./events.js";
import { monthLabel, todayISO } from "./format.js";
import { personSummary, recurrenceLabel } from "./team.js";

/** Boletos fora do mês em tela que vão para a IA: em aberto primeiro, no máximo estes. */
const MAX_OTHER_BILLS = 120;

function otherBills(state, snapshot) {
  const shown = new Set(snapshot.bills.map((bill) => bill.id));
  const rest = (state.bills ?? []).filter((bill) => !shown.has(bill.id));
  const open = rest.filter((bill) => billRemaining(bill) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paid = rest.filter((bill) => billRemaining(bill) <= 0).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  return [...open, ...paid].slice(0, MAX_OTHER_BILLS).map((bill) => ({
    credor: bill.creditor,
    total: bill.totalAmount,
    saldo: billRemaining(bill),
    vencimento: bill.dueDate,
    status: billStatus(bill),
  }));
}

export function summarizeForAI(state, snapshot, buckets) {
  return {
    hoje: todayISO(),
    mes: monthLabel(snapshot.monthKey),
    rendaMensal: state.settings.income || null,
    totais: {
      boletosNoMes: snapshot.billsTotal,
      boletosPagos: snapshot.billsPaid,
      pagoNoMes: snapshot.paidInMonth,
      boletosEmAberto: snapshot.billsRemaining,
      gastosNoCartao: snapshot.expensesTotal,
      boletosVencidos: snapshot.overdueCount,
      atrasadosDeMesesAnteriores: snapshot.carriedOverRemaining ?? 0,
    },
    termometro: buckets.buckets.map((bucket) => ({
      faixa: bucket.label,
      valor: bucket.amount,
      meta: `${Math.round(bucket.target * 100)}% da renda`,
      realizado: buckets.hasIncome ? `${Math.round((bucket.amount / buckets.income) * 100)}%` : null,
    })),
    boletos: snapshot.bills.map((bill) => ({
      credor: bill.creditor,
      categoria: bill.category,
      subcategoria: bill.subcategory,
      total: bill.totalAmount,
      pago: bill.paidAmount,
      saldo: billRemaining(bill),
      vencimento: bill.dueDate,
      status: billStatus(bill),
      observacoes: bill.notes || null,
    })),
    compromissos: upcomingEvents(state.events).slice(0, 30).map(({ title, date, time, notes }) => ({ titulo: title, data: date, hora: time || null, observacoes: notes || null })),
    // Sem isto a IA dizia que um boleto do ano que vem "não está cadastrado".
    boletosDeOutrosMeses: otherBills(state, snapshot),
    gastos: snapshot.expenses.map((expense) => ({
      descricao: expense.description,
      valor: expense.amount,
      categoria: expense.category,
      subcategoria: expense.subcategory,
      cartao: expense.cardName || null,
      data: String(expense.date).slice(0, 10),
    })),
    // Só o necessário para responder "quanto falta pagar pra equipe": chave
    // Pix, CPF e telefone não saem do aparelho.
    equipe: (state.people ?? []).map((person) => ({
      nome: person.name,
      tipo: person.kind === "freelancer" ? "freelancer" : "funcionário",
      ativo: person.active,
      recorrencia: recurrenceLabel(person),
      valorCombinado: person.agreedAmount,
      faltaPagar: personSummary(person, state.bills ?? [], snapshot.monthKey).pending,
    })),
    cartoes: state.cards.map((card) => ({
      nome: card.name,
      banco: card.bank,
      limite: card.limit,
      usado: card.used,
      disponivel: cardAvailable(card),
      fechaDia: card.closingDay,
      venceDia: card.dueDay,
    })),
  };
}

export function contextAsText(state, snapshot, buckets) {
  return JSON.stringify(summarizeForAI(state, snapshot, buckets));
}
