/**
 * Confere o valor lido no comprovante com o valor da baixa.
 *
 * - "match": bate (diferença de até 1 centavo).
 * - "interest": quitação total paga com valor maior (juros/multa) — aceita.
 * - "mismatch": não bate — a baixa fica travada até acertar o valor ou trocar o comprovante.
 * - "unknown": não deu para ler o valor.
 */
import { parseMoney, round2 } from "./format.js";

export function readAmount(value) {
  const parsed = parseMoney(typeof value === "number" ? value : String(value ?? ""));
  return parsed && parsed > 0 ? round2(parsed) : null;
}

export function checkReceipt({ read, typed, remaining }) {
  const amount = readAmount(read);
  const value = round2(typed);
  if (amount === null) return { status: "unknown", amount: null };
  if (Math.abs(amount - value) <= 0.01) return { status: "match", amount };
  const settles = value >= round2(remaining) - 0.005;
  if (settles && amount > value) return { status: "interest", amount, extra: round2(amount - value) };
  return { status: "mismatch", amount };
}
