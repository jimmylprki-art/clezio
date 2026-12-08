/**
 * Campo de dinheiro no jeito dos apps de banco: você digita só números e os
 * dois últimos viram centavos (2 9 1 7 4 8 → 2.917,48). Assim o teclado
 * numérico do iPhone, que não tem vírgula, não gera valor 100 vezes maior.
 */
const FORMAT = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Texto digitado → "2.917,48" (ou "" sem números). */
export function maskMoney(text) {
  const digits = String(text ?? "").replace(/\D/g, "").replace(/^0+/, "").slice(0, 13);
  if (!digits) return "";
  return FORMAT.format(Number(digits) / 100);
}

/** Número → texto do campo ("2.917,48"); vazio para 0 ou inválido. */
export function moneyText(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? FORMAT.format(Math.round(n * 100) / 100) : "";
}
