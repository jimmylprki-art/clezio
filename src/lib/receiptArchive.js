/**
 * Arquivo de comprovantes: junta os comprovantes das baixas (boletos, Pix,
 * contas criadas, valores recebidos) com a lista do servidor — assim aparece
 * também o comprovante de uma conta que foi apagada depois.
 */
import { paymentHistory } from "./finance.js";
import { monthKeyOf, toNumber } from "./format.js";

const day = (value) => (value ? String(value).slice(0, 10) : "");

/**
 * @returns Array<{ receiptId, creditor, category, amount, date, paidWith, direction, billId, orphan }>
 *   do mais novo para o mais velho.
 */
export function buildArchive({ bills = [], receivables = [], serverItems = [] }) {
  const byId = new Map();
  const photos = new Set();
  const add = (list, direction) => {
    for (const item of list) {
      if (item.photoId) photos.add(item.photoId);
      for (const payment of paymentHistory(item)) {
        if (!payment.receiptId || byId.has(payment.receiptId)) continue;
        byId.set(payment.receiptId, {
          receiptId: payment.receiptId,
          creditor: item.creditor,
          category: item.category ?? "",
          amount: toNumber(payment.amount),
          date: day(payment.date) || day(item.dueDate),
          paidWith: payment.paidWith ?? "",
          direction,
          billId: item.id,
          orphan: false,
        });
      }
    }
  };
  add(bills, "pay");
  add(receivables, "receive");

  for (const server of serverItems) {
    if (!server?.id || byId.has(server.id) || photos.has(server.id)) continue;
    const meta = server.meta ?? {};
    if (meta.kind === "photo") continue;
    byId.set(server.id, {
      receiptId: server.id,
      creditor: meta.creditor || "Comprovante sem conta",
      category: meta.category ?? "",
      amount: toNumber(meta.amount),
      date: day(meta.date) || day(server.createdAt),
      paidWith: meta.paidWith ?? "",
      direction: meta.direction === "receive" ? "receive" : "pay",
      billId: meta.billId ?? null,
      orphan: true,
    });
  }
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date) || a.creditor.localeCompare(b.creditor));
}

const norm = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Busca por nome, categoria ou valor; month "" = todos. */
export function filterArchive(entries, { query = "", month = "" } = {}) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (month && monthKeyOf(entry.date) !== month) return false;
    if (!words.length) return true;
    const text = norm(`${entry.creditor} ${entry.category} ${entry.paidWith} ${entry.amount.toFixed(2).replace(".", ",")}`);
    return words.every((word) => text.includes(word));
  });
}

/** Agrupa por mês ("2026-12"), mais novo primeiro, com o total de cada mês. */
export function groupByMonth(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const key = monthKeyOf(entry.date) || "sem-data";
    const group = groups.get(key) ?? { month: key, entries: [], paid: 0, received: 0 };
    group.entries.push(entry);
    if (entry.direction === "receive") group.received += entry.amount;
    else group.paid += entry.amount;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Nome do arquivo ao enviar/salvar: "2026-12-10 Enel 245,90.jpg". */
export function receiptFileName(entry) {
  const name = String(entry.creditor || "comprovante")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w .-]+/g, "")
    .trim()
    .slice(0, 40);
  return `${entry.date || "sem-data"} ${name} ${entry.amount.toFixed(2).replace(".", ",")}.jpg`;
}
