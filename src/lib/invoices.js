/**
 * Nota fiscal de quem é MEI (motoboy fixo, freelancer com CNPJ…).
 *
 * No cadastro da pessoa liga-se "Exige nota fiscal". No pagamento, a NF entra
 * como o comprovante: anexa a nota, ou paga sem ela com a senha do app. Pago
 * sem NF, o pagamento fica com a nota pendente: depois de 2 dias o app começa
 * a cobrar (aviso diário) até alguém anexar — o dono no app ou o funcionário
 * pelo link, em "Notas fiscais pendentes".
 */
import { parseDay, toISODay } from "./format.js";

/** Dias depois do pagamento sem NF até o app começar a cobrar. */
export const INVOICE_GRACE_DAYS = 2;

/** A pessoa deste pagamento exige nota fiscal? */
export function invoiceRequiredFor(bill, people) {
  if (!bill?.payeeId) return false;
  return Boolean((people ?? []).find((person) => person.id === bill.payeeId)?.requiresInvoice);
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

/** Campos do pagamento feito sem a NF (com a senha). */
export const invoiceSkipped = (reason, now = new Date()) => ({
  invoiceRequired: true,
  invoicePendingSince: toISODay(now),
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
