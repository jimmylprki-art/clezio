/**
 * Contexto financeiro enviado para a IA.
 *
 * A IA nunca recebe o estado bruto: recebe um recorte pequeno, com datas em
 * ISO e valores já calculados. Isso mantém o prompt curto, evita que o modelo
 * "recalcule" errado e reduz o que sai do dispositivo.
 */
import { billRemaining, billStatus, cardAvailable } from "./finance.js";
import { monthLabel, todayISO } from "./format.js";
import { personSummary, recurrenceLabel } from "./team.js";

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
