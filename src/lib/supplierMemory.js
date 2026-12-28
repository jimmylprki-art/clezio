/**
 * O que o app aprende com os boletos já cadastrados: a categoria de cada
 * fornecedor, os bancos usados para pagar e a busca.
 */
import { billRemaining, paymentHistory } from "./finance.js";
import { nameTokens, normName } from "./duplicates.js";
import { parseMoney, round2 } from "./format.js";

/**
 * Mesmo fornecedor: nome igual, ou todas as palavras que identificam o nome mais
 * curto aparecem no outro ("Segalas" e "SEGALAS ALIMENTOS LTDA"). Mais exigente
 * que a duplicidade, porque aqui não há valor nem data para confirmar.
 */
export function sameSupplier(a, b) {
  if (!normName(a) || !normName(b)) return false;
  if (normName(a) === normName(b)) return true;
  const [short, long] = [nameTokens(a), nameTokens(b)].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((token) => long.includes(token));
}

/** Categoria do último boleto cadastrado deste fornecedor, ou null. `bills` vem do mais novo para o mais antigo. */
export function lastCategoryFor(bills, creditor, categoryTree) {
  const usable = (bills ?? []).filter((bill) => !bill.payeeId && categoryTree?.[bill.category]);
  const found =
    usable.find((bill) => normName(bill.creditor) === normName(creditor) && normName(creditor)) ??
    usable.find((bill) => sameSupplier(bill.creditor, creditor));
  return found ? { category: found.category, subcategory: found.subcategory } : null;
}

/** Bancos/contas já usados nas baixas, do mais recente para o mais antigo. */
export function knownBanks(items, max = 6) {
  const seen = new Map();
  const payments = (items ?? []).flatMap((item) => item.payments ?? []).filter((payment) => payment.paidWith);
  payments.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  for (const { paidWith } of payments) if (!seen.has(normName(paidWith))) seen.set(normName(paidWith), paidWith);
  return [...seen.values()].slice(0, max);
}

/**
 * Busca de boletos por nome, valor ou data, em todos os meses e situações.
 * "segalas", "801,58", "07/12", "07/12/2026" e "sicredi" (banco da baixa) funcionam.
 */
export function searchBills(bills, query) {
  const text = String(query ?? "").trim();
  if (!text) return [];
  const date = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(text);
  let match;
  if (date) {
    const [, d, m, y] = date;
    const end = `-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    const year = y ? (y.length === 2 ? `20${y}` : y) : "";
    match = (bill) => bill.dueDate.endsWith(end) && bill.dueDate.startsWith(year);
  } else if (/^(r\$)?\s*[\d.,]+$/i.test(text)) {
    const value = round2(parseMoney(text) ?? 0);
    const whole = !/,\d/.test(text) && Number.isInteger(value);
    const fits = (amount) => (whole ? Math.floor(amount) === value : Math.abs(round2(amount) - value) < 0.005);
    match = (bill) => fits(bill.totalAmount) || fits(billRemaining(bill));
  } else {
    const words = normName(text).split(" ").filter(Boolean);
    if (!words.length) return [];
    match = (bill) => {
      const hay = normName([bill.creditor, bill.category, bill.subcategory, bill.notes, ...paymentHistory(bill).map((p) => p.paidWith)].join(" "));
      return words.every((word) => hay.includes(word));
    };
  }
  // Em aberto primeiro, o mais atrasado no topo; depois os pagos, do mais novo para o mais antigo.
  const open = (bill) => billRemaining(bill) > 0.005;
  return (bills ?? [])
    .filter(match)
    .sort((a, b) => Number(open(b)) - Number(open(a)) || (open(a) ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)));
}
