/**
 * Boleto em duplicidade: mesmo código de barras (linha digitável ou código
 * de 44 números, em qualquer formato) ou mesmo credor + valor + vencimento.
 */
import { barcodeIsValid } from "./barcodeCheck.js";
import { cleanBarcode } from "./due.js";
import { brl, round2, toNumber } from "./format.js";

/** Linha digitável (47 ou 48) ou código de barras (44) → a mesma chave de 44 números. */
export function barcodeKey(value) {
  const d = cleanBarcode(value);
  if (d.length === 44) return d;
  if (d.length === 47) {
    // Boleto bancário: banco+moeda, DV geral, fator+valor, campo livre (sem os DVs dos campos).
    return d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  }
  if (d.length === 48) {
    // Convênio/arrecadação: 4 blocos de 11 números + 1 DV cada.
    return d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
  }
  return d.length >= 20 ? d : "";
}

export const normName = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Palavras que não identificam o credor (o OCR lê "ENEL DISTRIBUICAO SAO PAULO S/A" ou "Enel").
const NOISE = new Set([
  "ltda", "sa", "s", "a", "me", "epp", "eireli", "cia", "de", "da", "do", "das", "dos", "e",
  "boleto", "pagamento", "fatura", "conta", "pix", "ref", "referente", "servicos", "servico",
  "comercio", "distribuidora", "distribuicao", "brasil", "the",
]);

export const nameTokens = (value) => normName(value).split(" ").filter((t) => t.length >= 3 && !NOISE.has(t) && !/^\d+$/.test(t));

/** Mesmo credor escrito de jeitos diferentes: igual, um contém o outro, ou dividem uma palavra que identifica. */
export function sameCreditor(a, b) {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const tx = nameTokens(a);
  const ty = new Set(nameTokens(b));
  return tx.some((t) => ty.has(t));
}

/** Códigos de 44 números que diferem em até 2 dígitos: o OCR errou um número. */
function nearSameCode(a, b) {
  if (!a || !b || a.length !== 44 || b.length !== 44) return false;
  let diff = 0;
  for (let i = 0; i < 44; i += 1) if (a[i] !== b[i] && (diff += 1) > 2) return false;
  return true;
}

const billCode = (bill) => bill?.barcode || bill?.externalMeta?.boletoCode || "";
const billCodeKey = (bill) => barcodeKey(billCode(bill));
const sameMoney = (a, b) => Math.abs(round2(toNumber(a)) - round2(toNumber(b))) < 0.005;

/**
 * Procura um boleto já cadastrado igual ao rascunho.
 * draft: { creditor, totalAmount, dueDate, barcode }
 * Devolve { bill, reason: "barcode" | "same" } ou null.
 *
 * Igual = mesmo código de barras (aceita até 2 números lidos errado pelo OCR),
 * ou mesmo valor + mesmo vencimento + mesmo credor (mesmo escrito diferente),
 * desde que os dois não tenham códigos de barras válidos e diferentes. Código que
 * não passa no dígito verificador foi lido errado: não prova que é outro boleto.
 */
export function findDuplicateBill(bills, draft) {
  const code = barcodeKey(draft?.barcode || "");
  const codeOk = barcodeIsValid(draft?.barcode || "");
  const isOther = (bill, other) => Boolean(code && other && other !== code && codeOk && barcodeIsValid(billCode(bill)));
  const amount = round2(toNumber(draft?.totalAmount));
  const due = String(draft?.dueDate ?? "").slice(0, 10);

  for (const bill of bills ?? []) {
    const other = billCodeKey(bill);
    if (code && other && (other === code || (nearSameCode(other, code) && !isOther(bill, other)))) return { bill, reason: "barcode" };
  }
  if (!due || !(amount > 0)) return null;
  for (const bill of bills ?? []) {
    const other = billCodeKey(bill);
    if (isOther(bill, other)) continue; // dois boletos diferentes
    if (
      String(bill.dueDate ?? "").slice(0, 10) === due &&
      sameMoney(bill.totalAmount, amount) &&
      sameCreditor(bill.creditor, draft?.creditor)
    ) {
      return { bill, reason: "same" };
    }
  }
  return null;
}

/** Gasto repetido: mesmo valor, mesmo dia e mesma descrição (mesmo escrita diferente). */
export function findDuplicateExpense(expenses, draft) {
  const day = String(draft?.date ?? "").slice(0, 10);
  if (!day || !(round2(toNumber(draft?.amount)) > 0)) return null;
  return (
    (expenses ?? []).find(
      (e) =>
        String(e.date ?? "").slice(0, 10) === day &&
        sameMoney(e.amount, draft.amount) &&
        sameCreditor(e.description, draft.description),
    ) ?? null
  );
}

/** Texto para mostrar quando o cadastro é barrado. */
export function duplicateMessage(dup) {
  if (!dup) return "";
  const { bill, reason } = dup;
  const [y, m, d] = String(bill.dueDate ?? "").split("-");
  const when = d ? `${d}/${m}/${y}` : "sem data";
  const what = `${bill.creditor}, ${brl(bill.totalAmount)}, vence ${when}`;
  return reason === "barcode"
    ? `Este boleto já está cadastrado (mesmo código de barras): ${what}.`
    : `Já existe um boleto igual: ${what}.`;
}
