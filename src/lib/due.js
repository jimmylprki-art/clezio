/**
 * Destaque de vencimento (boleto, Pix da equipe, tudo que tem data):
 * vencido = vermelho forte; vence hoje ou em até 3 dias = vermelho claro.
 */
import { isBillSettled } from "./finance.js";
import { daysUntil } from "./format.js";

export const SOON_DAYS = 3;

/** "overdue" | "today" | "soon" | null */
export function dueTone(bill, now = new Date()) {
  if (!bill?.dueDate || isBillSettled(bill)) return null;
  const days = daysUntil(bill.dueDate, now);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= SOON_DAYS) return "soon";
  return null;
}

/** Fundo e borda do cartão. */
export const DUE_CARD = {
  overdue: "bg-red-50 ring-2 ring-red-400",
  today: "bg-red-50 ring-2 ring-red-300",
  soon: "bg-rose-50 ring-1 ring-rose-300",
};

/** Cor do texto do prazo. */
export const DUE_TEXT = {
  overdue: "text-red-700",
  today: "text-red-600",
  soon: "text-rose-600",
};

/** Linha digitável/código de barras: só os números (44, 47 ou 48 dígitos). */
export function cleanBarcode(value) {
  return String(value ?? "").replace(/\D/g, "").slice(0, 48);
}

export const barcodeLooksValid = (digits) => [44, 47, 48].includes(String(digits ?? "").length);

/** Agrupa para leitura: 23793.38128 60000.000003 ... (só visual; copia sem espaços). */
export function formatBarcode(digits) {
  const d = cleanBarcode(digits);
  if (d.length === 47) {
    return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d.slice(32, 33)} ${d.slice(33)}`;
  }
  return d.replace(/(\d{12})(?=\d)/g, "$1 ");
}
