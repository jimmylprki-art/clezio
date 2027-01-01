/**
 * Nota fiscal dos pagamentos a funcionários e freelancers.
 *
 * Vem ligada para todos eles; no cadastro dá para dispensar quem não emite nota
 * (e ligar para um fornecedor). No pagamento, a NF entra como o comprovante:
 * anexa a nota, ou paga sem ela com a senha do app. Pago sem NF, a nota aparece
 * como pendente na hora e, depois de 2 dias, o app cobra todo dia até alguém
 * anexar — o dono no app ou o funcionário pelo link, em "Notas fiscais pendentes".
 */
import { parseDay, toISODay } from "./format.js";
import { TEAM_CATEGORY } from "./team.js";

/** Dias depois do pagamento sem NF até o app começar a cobrar. */
export const INVOICE_GRACE_DAYS = 2;

/**
 * Este pagamento exige nota fiscal? Vale o cadastro da pessoa; conta da Equipe
 * sem pessoa ligada (lançada à mão ou de cadastro apagado) também exige.
 */
export function invoiceRequiredFor(bill, people) {
  if (!bill) return false;
  const person = bill.payeeId ? (people ?? []).find((item) => item.id === bill.payeeId) : null;
  return person ? Boolean(person.requiresInvoice) : bill.category === TEAM_CATEGORY;
}

/** Pagamento que ficou sem a nota fiscal (e ainda não chegou). */
export const isInvoicePending = (bill) => Boolean(bill?.invoicePendingSince) && !bill?.invoiceId;

const daysBetween = (fromIso, toIso) => Math.round((parseDay(toIso) - parseDay(fromIso)) / 86_400_000);

/** Já passou o prazo de 2 dias: o app cobra. */
export function invoiceOverdue(bill, now = new Date()) {
  if (!isInvoicePending(bill)) return false;
  return daysBetween(String(bill.invoicePendingSince).slice(0, 10), toISODay(now)) >= INVOICE_GRACE_DAYS;
}

/** Todos os pagamentos com NF pendente, os mais antigos primeiro. */
export function pendingInvoices(bills) {
  return (bills ?? [])
    .filter(isInvoicePending)
    .sort((a, b) => String(a.invoicePendingSince).localeCompare(String(b.invoicePendingSince)));
}

/** Dia em que o app começa a cobrar a nota (AAAA-MM-DD). */
export function invoiceNagStart(bill) {
  const date = parseDay(String(bill.invoicePendingSince).slice(0, 10));
  date.setDate(date.getDate() + INVOICE_GRACE_DAYS);
  return toISODay(date);
}

/** Campos do pagamento quando a NF foi anexada. */
export const invoiceAttached = (invoiceId, from = "owner", now = new Date()) => ({
  invoiceId,
  invoicePendingSince: null,
  invoiceAttachedAt: now.toISOString(),
  invoiceFrom: from,
});

/** Campos do pagamento feito sem a NF (com a senha). `since`: pendência de uma parcela anterior, que não recomeça o prazo. */
export const invoiceSkipped = (reason, now = new Date(), since = null) => ({
  invoiceRequired: true,
  invoicePendingSince: since || toISODay(now),
  invoiceSkipReason: String(reason ?? "").trim().slice(0, 200),
});

/**
 * Pedidos de NF para o link do funcionário: só o que ele precisa ver para
 * anexar (quem, quanto, quando). O id é o do pagamento no app.
 */
export function invoiceRequestsForPublish(bills) {
  return pendingInvoices(bills).map((bill) => {
    const paid = (bill.payments ?? []).filter((payment) => payment.date).at(-1)?.date ?? bill.invoicePendingSince;
    return {
      id: bill.id,
      payeeId: bill.payeeId ?? null,
      payeeName: bill.creditor,
      amount: bill.paidAmount || bill.totalAmount,
      paidAt: String(paid).slice(0, 10),
      description: String(bill.notes ?? "").slice(0, 120),
    };
  });
}
