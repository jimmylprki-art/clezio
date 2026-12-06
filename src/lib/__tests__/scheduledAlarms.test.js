import { describe, expect, it } from "vitest";
import { MAX_ALARMS, alarmId, plannedAlarms } from "../scheduledAlarms.js";

const NOW = new Date(2026, 11, 6, 15, 0); // 06/12/2026 15:00
const bill = (over = {}) => ({ id: "b1", creditor: "Celesc", totalAmount: 100, paidAmount: 0, dueDate: "2026-12-20", category: "Moradia", ...over });
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("plannedAlarms", () => {
  it("boleto futuro: 10, 7, 1 dia antes e no dia, às 08:30", () => {
    const plan = plannedAlarms({ bills: [bill()] }, NOW);
    const days = plan.filter((a) => a.billId === "b1" && !a.title.startsWith("Em atraso")).map((a) => iso(a.at));
    expect(days).toEqual(["2026-12-10", "2026-12-13", "2026-12-19", "2026-12-20"]);
    expect(plan.every((a) => a.at.getHours() === 8 && a.at.getMinutes() === 30)).toBe(true);
    expect(plan[0].title).toBe("Boleto: Celesc");
    expect(plan.at(-1).title).toBe("Em atraso: Celesc"); // depois do vencimento, dentro do horizonte
  });

  it("vencido: um aviso por dia somando os atrasados, começando amanhã (hoje 08:30 já passou)", () => {
    const plan = plannedAlarms({ bills: [bill({ dueDate: "2026-11-20" }), bill({ id: "b2", creditor: "Vivo", dueDate: "2026-12-01" })] }, NOW);
    expect(iso(plan[0].at)).toBe("2026-12-07");
    expect(plan[0].title).toBe("2 contas em atraso");
    expect(plan[0].body).toMatch(/200,00/);
    expect(new Set(plan.map((a) => iso(a.at))).size).toBe(plan.length);
  });

  it("boleto quitado não toca", () => {
    expect(plannedAlarms({ bills: [bill({ paidAmount: 100 })] }, NOW)).toEqual([]);
  });

  it("recorrente da Equipe não lançado toca no dia; lançado usa o aviso do pagamento", () => {
    const person = { id: "p1", name: "Ana", active: true, recurring: true, agreedAmount: 50, frequency: "weekly", weekday: 1, weekdays: [], paymentDay: 5 };
    const plan = plannedAlarms({ bills: [], people: [person] }, NOW);
    expect(plan.map((a) => iso(a.at))).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(plan[0].title).toBe("Pagamento da equipe: Ana");

    const launched = bill({ id: "t1", creditor: "Ana", payeeId: "p1", dueDate: "2026-12-07", category: "Equipe" });
    const withBill = plannedAlarms({ bills: [launched], people: [person] }, NOW);
    expect(withBill.filter((a) => iso(a.at) === "2026-12-07").map((a) => a.title)).toEqual(["Pagamento da equipe: Ana"]);
    expect(withBill.find((a) => iso(a.at) === "2026-12-07").billId).toBe("t1");
  });

  it("nunca passa do limite do iPhone e ids são estáveis", () => {
    const people = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, active: true, recurring: true, agreedAmount: 10, frequency: "daily", weekdays: [0, 1, 2, 3, 4, 5, 6] }));
    expect(plannedAlarms({ people }, NOW).length).toBe(MAX_ALARMS);
    expect(alarmId("x")).toBe(alarmId("x"));
    expect(alarmId("x")).not.toBe(alarmId("y"));
    expect(alarmId("x")).toBeGreaterThan(0);
  });
});
