import { describe, expect, it } from "vitest";
import { agendaItems, dailyBrief, monthRing, weekStrip } from "../agenda.js";

const NOW = new Date(2026, 11, 6, 9, 0);
const bill = (id, creditor, dueDate, total, paid = 0) => ({ id, creditor, dueDate, totalAmount: total, paidAmount: paid });
const bills = [
  bill("a", "Vivo", "2026-12-15", 99.9),
  bill("b", "Celesc", "2026-11-20", 285.5),
  bill("c", "Ana", "2026-12-06", 150),
  bill("d", "Aluguel", "2026-12-05", 1400, 1400),
  bill("e", "Longe", "2027-03-01", 50),
];

describe("agenda", () => {
  it("atrasadas primeiro, depois por data; sem quitadas nem muito longe", () => {
    expect(agendaItems(bills, NOW).map((i) => i.bill.creditor)).toEqual(["Celesc", "Ana", "Vivo"]);
  });

  it("faixa da semana conta as contas de cada dia", () => {
    const strip = weekStrip(bills, NOW);
    expect(strip).toHaveLength(7);
    expect(strip[0]).toMatchObject({ iso: "2026-12-06", count: 1 });
    expect(strip[1].count).toBe(0);
  });

  it("anel separa pago, vencido e a pagar", () => {
    const ring = monthRing({ paidInMonth: 1400, billsRemaining: 535.4 }, bills, NOW);
    expect(ring.overdue).toBeCloseTo(285.5);
    expect(ring.remaining).toBeCloseTo(249.9);
    expect(ring.percentPaid).toBe(72);
  });

  it("recado fala do atraso e do que vence hoje", () => {
    const brief = dailyBrief(bills, NOW);
    expect(brief.greeting).toBe("Bom dia");
    expect(brief.parts.map((p) => p.text)).toEqual(["Celesc está atrasada", "hoje vence Ana"]);
    expect(brief.parts[0].danger).toBe(true);
    expect(dailyBrief([bill("x", "Vivo", "2026-12-09", 10)], NOW).parts[0].text).toMatch(/A próxima é Vivo, em 3 dia/);
  });
});
