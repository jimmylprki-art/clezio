/** Juros e multas pagos: o que cada comprovante mostra acima do valor original da conta. */
import { paymentHistory } from "./finance.js";
import { monthKeyOf, round2, toNumber } from "./format.js";

export const paymentInterest = (payment) =>
  payment?.receiptAmount > 0 ? Math.max(0, round2(toNumber(payment.receiptAmount) - toNumber(payment.amount))) : 0;

export const billInterest = (bill) => round2(paymentHistory(bill).reduce((sum, payment) => sum + paymentInterest(payment), 0));

/** Totais do mês e de sempre, separados em boletos e cartões. */
export function interestSummary({ bills = [], cards = [] }, monthKey) {
  const sum = (items) => {
    const out = { month: 0, total: 0 };
    for (const item of items) {
      for (const payment of item.payments ?? []) {
        const value = paymentInterest(payment);
        out.total += value;
        if (payment.date && monthKeyOf(payment.date) === monthKey) out.month += value;
      }
    }
    return { month: round2(out.month), total: round2(out.total) };
  };
  const fromBills = sum(bills);
  const fromCards = sum(cards);
  return { bills: fromBills, cards: fromCards, month: round2(fromBills.month + fromCards.month), total: round2(fromBills.total + fromCards.total) };
}
