/**
 * Confere o valor lido no comprovante com o valor da baixa.
 *
 * - "match": bate (diferença de até 1 centavo).
 * - "interest": quitação total paga com valor maior (juros/multa) — aceita.
 * - "mismatch": não bate — a baixa fica travada até acertar o valor ou trocar o comprovante.
 * - "interest_high": quitação com valor bem maior que o saldo — só com confirmação.
 * - "other_payee": o valor bate, mas foi pago para outro nome — só com confirmação.
 * - "not_receipt": a foto não é um comprovante — baixa travada.
 * - "unknown": é comprovante mas não deu para ler o valor, ou a IA não respondeu.
 */
import { sameCreditor } from "./duplicates.js";
import { parseMoney, round2 } from "./format.js";

/** Juros e multa até 20% do saldo passam direto; acima disso a pessoa confirma. */
const MAX_EXTRA = 0.2;

/** Situações em que a baixa só sai com a pessoa marcando que conferiu. */
export const NEEDS_CONFIRM = new Set(["unknown", "interest_high", "other_payee"]);

export function readAmount(value) {
  const parsed = parseMoney(typeof value === "number" ? value : String(value ?? ""));
  return parsed && parsed > 0 ? round2(parsed) : null;
}

/**
 * answered: a IA leu a foto (false = sem conexão). isReceipt/payee: o que ela viu.
 * creditor: de quem é a conta; vazio quando não dá para comparar (recebimento, cartão).
 */
export function checkReceipt({ read, typed, remaining, answered = false, isReceipt, payee = "", creditor = "" }) {
  const amount = readAmount(read);
  if (isReceipt === false || (answered && isReceipt !== true && amount === null)) return { status: "not_receipt", amount };
  if (amount === null) return { status: "unknown", amount: null };
  const due = round2(remaining);
  // Digitar mais que o saldo não paga mais: o que vale é o saldo.
  const value = Math.min(round2(typed), due);
  const extra = round2(amount - value);
  const settles = value >= due - 0.005;
  let status = "mismatch";
  if (Math.abs(extra) <= 0.01) status = "match";
  else if (settles && extra > 0) status = extra <= value * MAX_EXTRA ? "interest" : "interest_high";
  if (status === "mismatch" || status === "interest_high") return { status, amount, ...(status === "mismatch" ? {} : { extra }) };
  const name = String(payee ?? "").trim();
  if (name && creditor && !sameCreditor(name, creditor)) return { status: "other_payee", amount, payee: name, extra: Math.max(0, extra) };
  return status === "interest" ? { status, amount, extra } : { status, amount };
}

/** Impressão da foto, para o mesmo arquivo não dar baixa em duas contas. */
export function photoKey(data) {
  const text = String(data ?? "");
  if (!text) return "";
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/** Conta que já usou esta mesma foto de comprovante, ou null. */
export function receiptUsedBy(items, key) {
  if (!key) return null;
  return (items ?? []).find((item) => (item.payments ?? []).some((payment) => payment.receiptKey === key)) ?? null;
}
