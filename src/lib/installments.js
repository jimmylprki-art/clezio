/** Conta em parcelas mensais: datas para conferir e os boletos de cada parcela. */
import { parseDay, toISODay, uid } from "./format.js";

export const MAX_INSTALLMENTS = 60;

/** Mesma data nos meses seguintes; dia 31 cai no último dia do mês mais curto. */
export function installmentDates(firstIso, count) {
  const first = parseDay(firstIso);
  const total = Math.min(MAX_INSTALLMENTS, Math.max(1, Math.round(Number(count)) || 1));
  return Array.from({ length: total }, (_, i) => {
    const last = new Date(first.getFullYear(), first.getMonth() + i + 1, 0).getDate();
    return toISODay(new Date(first.getFullYear(), first.getMonth() + i, Math.min(first.getDate(), last), 12));
  });
}

export const isWeekend = (iso) => [0, 6].includes(parseDay(iso).getDay());

/** Só a primeira parcela leva o código de barras: cada parcela tem o seu. */
export function installmentBills(input, dates) {
  if (dates.length < 2) return [{ ...input, dueDate: dates[0] ?? input.dueDate }];
  const group = uid("parc");
  return dates.map((dueDate, i) => ({
    ...input,
    dueDate,
    barcode: i === 0 ? input.barcode : "",
    installment: { number: i + 1, of: dates.length, group },
  }));
}

export function normalizeInstallment(raw) {
  const number = Number(raw?.number);
  const of = Number(raw?.of);
  return number >= 1 && of >= 2 && number <= of ? { number, of, group: String(raw.group ?? "") } : null;
}

/** Campo "Parcelas": { count: texto digitado, dates: datas mudadas à mão por posição }. */
export const ONE_INSTALLMENT = { count: "1", dates: {} };

export function resolveDates(value, firstDate) {
  return installmentDates(firstDate, value.count).map((date, index) => (index > 0 && value.dates[index]) || date);
}
