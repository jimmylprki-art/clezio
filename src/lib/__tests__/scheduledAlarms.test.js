import { describe, expect, it } from "vitest";
import { uid } from "../format.js";
import { MAX_ALARMS, alarmId, alarmMinutes, plannedAlarms } from "../scheduledAlarms.js";

const NOW = new Date(2026, 11, 6, 15, 0); // 06/12/2026 15:00
const bill = (over = {}) => ({ id: "b1", creditor: "Celesc", totalAmount: 100, paidAmount: 0, dueDate: "2026-12-20", category: "Moradia", ...over });
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("plannedAlarms", () => {
  it("boleto futuro: 10, 7, 1 dia antes às 09:30; no dia repete a cada 2 horas até 17:30", () => {
    const plan = plannedAlarms({ bills: [bill()] }, NOW);
    const due = plan.filter((a) => a.billId === "b1" && !a.title.startsWith("Em atraso"));
    expect([...new Set(due.map((a) => iso(a.at)))]).toEqual(["2026-12-10", "2026-12-13", "2026-12-19", "2026-12-20"]);
    expect(due.filter((a) => iso(a.at) === "2026-12-19").map((a) => a.at.getHours())).toEqual([9]);
    expect(due.filter((a) => iso(a.at) === "2026-12-20").map((a) => `${a.at.getHours()}:${a.at.getMinutes()}`)).toEqual([
      "9:30", "11:30", "13:30", "15:30", "17:30",
    ]);
    expect(plan.every((a) => a.at.getMinutes() === 30 && a.at.getHours() >= 9 && a.at.getHours() <= 17)).toBe(true);
    expect(new Set(plan.map((a) => a.id)).size).toBe(plan.length);
    expect(plan[0].title).toBe("Boleto: Celesc");
    expect(plan.at(-1).title).toBe("Em atraso: Celesc"); // depois do vencimento, dentro do horizonte
  });

  it("vencido: um aviso somando os atrasados, 5 vezes por dia, começando no próximo horário", () => {
    const plan = plannedAlarms({ bills: [bill({ dueDate: "2026-11-20" }), bill({ id: "b2", creditor: "Vivo", dueDate: "2026-12-01" })] }, NOW);
    // 15:00 de hoje: ainda toca às 15:30 e 17:30
    expect(plan.slice(0, 3).map((a) => `${iso(a.at)} ${a.at.getHours()}`)).toEqual(["2026-12-06 15", "2026-12-06 17", "2026-12-07 9"]);
    expect(plan[0].title).toBe("2 contas em atraso");
    expect(plan[0].body).toMatch(/200,00/);
    expect(new Set(plan.map((a) => a.at.getTime())).size).toBe(plan.length);
  });

  it("boleto quitado não toca", () => {
    expect(plannedAlarms({ bills: [bill({ paidAmount: 100 })] }, NOW)).toEqual([]);
  });

  it("recorrente da Equipe não lançado toca no dia; lançado usa o aviso do pagamento", () => {
    const person = { id: "p1", name: "Ana", active: true, recurring: true, agreedAmount: 50, frequency: "weekly", weekday: 1, weekdays: [], paymentDay: 5 };
    const plan = plannedAlarms({ bills: [], people: [person] }, NOW);
    expect([...new Set(plan.map((a) => iso(a.at)))]).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(plan.length).toBe(15);
    expect(plan[0].title).toBe("Pagamento da equipe: Ana");

    const launched = bill({ id: "t1", creditor: "Ana", payeeId: "p1", dueDate: "2026-12-07", category: "Equipe" });
    const withBill = plannedAlarms({ bills: [launched], people: [person] }, NOW);
    expect(new Set(withBill.filter((a) => iso(a.at) === "2026-12-07").map((a) => a.title))).toEqual(new Set(["Pagamento da equipe: Ana"]));
    expect(withBill.filter((a) => iso(a.at) === "2026-12-07")).toHaveLength(5);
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

describe("valores a receber (categorias \"Me devem\")", () => {
  it("avisa antes e no dia como 'A receber' e lembra uma vez por dia quando atrasa", () => {
    const now = new Date(2026, 11, 6, 8, 0);
    const plan = plannedAlarms(
      {
        receivables: [
          { id: "r1", creditor: "João", totalAmount: 500, paidAmount: 0, dueDate: "2026-12-08" },
          { id: "r2", creditor: "Maria", totalAmount: 200, paidAmount: 0, dueDate: "2026-12-01" },
          { id: "r3", creditor: "Pago", totalAmount: 100, paidAmount: 100, dueDate: "2026-12-08" },
        ],
      },
      now,
    );
    const joao = plan.filter((a) => a.title === "A receber: João");
    expect(joao.length).toBeGreaterThan(0);
    expect(joao[0].body).toMatch(/para receber/);
    const late = plan.filter((a) => /te devendo|a receber atrasados/.test(a.title));
    expect(late[0].title).toBe("Maria está te devendo");
    expect(new Set(late.map((a) => a.at.toDateString())).size).toBe(late.length);
    expect(plan.some((a) => /Pago/.test(a.title))).toBe(false);
    expect(plan.some((a) => /contas em atraso|Em atraso/.test(a.title))).toBe(false);
  });
});

describe("alarme a partir da hora do lançamento", () => {
  const idAt = (h, m) => `bill-${new Date(2026, 11, 5, h, m).getTime().toString(36)}-ab12c`;
  const times = (plan, day) => plan.filter((a) => iso(a.at) === day).map((a) => `${a.at.getHours()}:${String(a.at.getMinutes()).padStart(2, "0")}`);

  it("lançada às 14:20 avisa às 14:20 e, no dia, repete até as 20:00", () => {
    const plan = plannedAlarms({ bills: [bill({ id: idAt(14, 20) })] }, NOW);
    expect(times(plan, "2026-12-10")).toEqual(["14:20"]);
    expect(times(plan, "2026-12-20")).toEqual(["14:20", "16:20", "18:20"]);
    expect(times(plan, "2026-12-21")).toEqual(["14:20", "16:20", "18:20"]);
  });

  it("de madrugada começa às 08:00 e tarde da noite toca às 20:00", () => {
    expect(times(plannedAlarms({ bills: [bill({ id: idAt(3, 10) })] }, NOW), "2026-12-20")).toEqual(["8:00", "10:00", "12:00", "14:00", "16:00"]);
    expect(times(plannedAlarms({ bills: [bill({ id: idAt(23, 45) })] }, NOW), "2026-12-20")).toEqual(["20:00"]);
  });

  it("formulário externo usa a hora do envio, não a da importação", () => {
    const sent = new Date(2026, 11, 5, 11, 5).toISOString();
    const plan = plannedAlarms({ bills: [bill({ id: idAt(18, 0), externalMeta: { createdAt: sent } })] }, NOW);
    expect(times(plan, "2026-12-10")).toEqual(["11:05"]);
  });

  it("gerada pela recorrência fica às 09:30", () => {
    expect(times(plannedAlarms({ bills: [bill({ id: idAt(14, 20), autoGenerated: true })] }, NOW), "2026-12-10")).toEqual(["9:30"]);
  });

  it("várias em atraso: um aviso só, na hora da lançada mais cedo", () => {
    const bills = [bill({ id: idAt(16, 0), dueDate: "2026-12-01" }), bill({ id: idAt(10, 15), creditor: "Vivo", dueDate: "2026-12-02" })];
    const plan = plannedAlarms({ bills }, NOW);
    expect(times(plan, "2026-12-07")).toEqual(["10:15", "12:15", "14:15", "16:15", "18:15"]);
    expect(plan[0].title).toBe("2 contas em atraso");
  });

  it("id criado pelo app de verdade traz a hora", () => {
    const now = new Date();
    const expected = Math.min(1200, Math.max(480, now.getHours() * 60 + now.getMinutes()));
    expect(Math.abs(alarmMinutes({ id: uid("bill") }) - expected)).toBeLessThanOrEqual(1);
  });
});
