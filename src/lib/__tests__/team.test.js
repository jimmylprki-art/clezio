import { describe, expect, it } from "vitest";
import { applyPayment } from "../finance.js";
import {
  dueRecurringPayments,
  isTeamBill,
  pruneFutureAutoPayments,
  mergePerson,
  normalizePerson,
  paymentHistory,
  personSummary,
  recurrenceLabel,
  teamPaymentBill,
  teamTotals,
} from "../team.js";
import { applyRecurring, createInitialState, hydrate, normalizeBill } from "../../state/initialState.js";
import { localAnswer } from "../localAdvisor.js";

const bill = (overrides = {}) => ({
  id: "b1",
  creditor: "Ana",
  category: "Equipe",
  subcategory: "Funcionários",
  totalAmount: 1000,
  paidAmount: 0,
  dueDate: "2026-12-05",
  payeeId: "p1",
  payments: [],
  ...overrides,
});

describe("applyPayment · histórico de baixas", () => {
  it("registra a baixa com data e valor", () => {
    const paid = applyPayment(bill(), 400, new Date(2026, 11, 5, 10, 0));
    expect(paid.paidAmount).toBe(400);
    expect(paid.payments).toEqual([{ date: "2026-12-05T10:00:00", amount: 400 }]);
  });

  it("baixa maior que o saldo registra só o que faltava", () => {
    const first = applyPayment(bill(), 400, new Date(2026, 11, 5, 10, 0));
    const second = applyPayment(first, 900, new Date(2026, 11, 6, 9, 30));
    expect(second.paidAmount).toBe(1000);
    expect(second.payments[1]).toEqual({ date: "2026-12-06T09:30:00", amount: 600 });
  });

  it("valor zero ou boleto quitado não muda nada", () => {
    const original = bill();
    expect(applyPayment(original, 0)).toBe(original);
    const settled = bill({ paidAmount: 1000 });
    expect(applyPayment(settled, 50)).toBe(settled);
  });

  it("boleto sem payments (antigo) ganha a lista na primeira baixa, com o valor anterior sem data", () => {
    const old = bill({ payments: undefined, paidAmount: 200 });
    expect(applyPayment(old, 100, new Date(2026, 11, 5, 8)).payments).toEqual([
      { date: null, amount: 200 },
      { date: "2026-12-05T08:00:00", amount: 100 },
    ]);
  });
});

describe("paymentHistory", () => {
  it("boleto pago antes do histórico aparece sem data", () => {
    expect(paymentHistory({ paidAmount: 300 })).toEqual([{ date: null, amount: 300 }]);
  });

  it("boleto em aberto sem baixas tem histórico vazio", () => {
    expect(paymentHistory({ paidAmount: 0, payments: [] })).toEqual([]);
  });

  it("usa payments quando existe", () => {
    const payments = [{ date: "2026-12-05T10:00:00", amount: 100 }];
    expect(paymentHistory({ paidAmount: 100, payments })).toEqual(payments);
  });
});

describe("normalizePerson", () => {
  it("preenche os padrões", () => {
    const person = normalizePerson({ name: "Ana" }, new Date(2026, 11, 6, 12));
    expect(person).toMatchObject({
      name: "Ana",
      kind: "employee",
      pixKeyType: "cpf",
      agreedAmount: 0,
      active: true,
      recurring: false,
      frequency: "monthly",
      paymentDay: 5,
      weekday: 5,
      weekdays: [1, 2, 3, 4, 5],
      startDate: "2026-12-06",
      generatedDates: [],
    });
    expect(person.id).toMatch(/^person-/);
  });

  it("lê valor digitado e limita dias inválidos", () => {
    const person = normalizePerson({ name: "Bia", agreedAmount: "1.500,00", paymentDay: 40, weekday: 9, weekdays: [0, 7, 3, 3] });
    expect(person.agreedAmount).toBe(1500);
    expect(person.paymentDay).toBe(5);
    expect(person.weekday).toBe(5);
    expect(person.weekdays).toEqual([0, 3]);
  });

  it("tipo e frequência desconhecidos caem no padrão", () => {
    expect(normalizePerson({ kind: "x", frequency: "anual" })).toMatchObject({ kind: "employee", frequency: "monthly" });
  });
});

describe("recurrenceLabel", () => {
  it.each([
    [{ recurring: false }, null],
    [{ recurring: true, frequency: "monthly", paymentDay: 5 }, "Todo dia 5"],
    [{ recurring: true, frequency: "weekly", weekday: 5 }, "Toda sexta"],
    [{ recurring: true, frequency: "weekly", weekday: 0 }, "Todo domingo"],
    [{ recurring: true, frequency: "daily", weekdays: [1, 2, 3, 4, 5] }, "Diária seg–sex"],
    [{ recurring: true, frequency: "daily", weekdays: [0, 1, 2, 3, 4, 5, 6] }, "Diária todos os dias"],
    [{ recurring: true, frequency: "daily", weekdays: [1, 3, 5] }, "Diária seg, qua, sex"],
  ])("%s → %s", (person, expected) => {
    expect(recurrenceLabel(person)).toBe(expected);
  });
});

describe("dueRecurringPayments", () => {
  const person = (overrides = {}) =>
    normalizePerson({ id: "p1", name: "Ana", agreedAmount: 1500, recurring: true, ...overrides });

  it("mensal dia 31 só cria quando o vencimento (30/11) está a 10 dias ou menos", () => {
    const ana = person({ paymentDay: 31, startDate: "2026-11-01" });
    expect(dueRecurringPayments([ana], new Date(2026, 10, 5, 12))).toEqual([]);
    expect(dueRecurringPayments([ana], new Date(2026, 10, 25, 12))).toEqual([
      { personId: "p1", dueDate: "2026-11-30", amount: 1500, description: "Pagamento novembro/2026" },
    ]);
  });

  it("mensal dia 2 em 25/12 já cria janeiro", () => {
    const ana = person({ paymentDay: 2, startDate: "2026-12-20" });
    expect(dueRecurringPayments([ana], new Date(2026, 11, 25, 12)).map((p) => p.dueDate)).toEqual(["2027-01-02"]);
  });

  it("semanal na sexta: atrasada desde o cadastro e a próxima em até 7 dias", () => {
    const bia = person({ frequency: "weekly", weekday: 5, startDate: "2026-12-01" });
    const due = dueRecurringPayments([bia], new Date(2026, 11, 6, 12));
    expect(due.map((p) => p.dueDate)).toEqual(["2026-12-04", "2026-12-11"]);
    expect(due[0].description).toBe("Semana de 04/12");
  });

  it("diária seg–sex: dias trabalhados desde o cadastro e amanhã", () => {
    const caio = person({ frequency: "daily", startDate: "2026-12-03", agreedAmount: 150 });
    const due = dueRecurringPayments([caio], new Date(2026, 11, 6, 12));
    expect(due.map((p) => p.dueDate)).toEqual(["2026-12-03", "2026-12-04", "2026-12-07"]);
    expect(due[0]).toMatchObject({ amount: 150, description: "Diária 03/12" });
  });

  it("vencimento já gerado não volta (mesmo se o pagamento foi apagado)", () => {
    const bia = person({ frequency: "weekly", weekday: 5, startDate: "2026-12-01", generatedDates: ["2026-12-04"] });
    expect(dueRecurringPayments([bia], new Date(2026, 11, 6, 12)).map((p) => p.dueDate)).toEqual(["2026-12-11"]);
  });

  it("não olha mais de 60 dias para trás", () => {
    const caio = person({ frequency: "daily", weekdays: [0, 1, 2, 3, 4, 5, 6], startDate: "2026-01-01" });
    const due = dueRecurringPayments([caio], new Date(2026, 11, 6, 12));
    expect(due[0].dueDate).toBe("2026-10-07");
    expect(due.at(-1).dueDate).toBe("2026-12-07");
  });

  it("inativa, não recorrente ou sem valor não gera nada", () => {
    const now = new Date(2026, 11, 6, 12);
    const base = { frequency: "daily", startDate: "2026-12-01" };
    expect(dueRecurringPayments([person({ ...base, active: false })], now)).toEqual([]);
    expect(dueRecurringPayments([person({ ...base, recurring: false })], now)).toEqual([]);
    expect(dueRecurringPayments([person({ ...base, agreedAmount: 0 })], now)).toEqual([]);
  });
});

describe("personSummary e teamTotals", () => {
  const now = new Date(2026, 11, 10, 12);
  const ana = normalizePerson({ id: "p1", name: "Ana" });
  const bia = normalizePerson({ id: "p2", name: "Bia", kind: "freelancer" });
  const bills = [
    bill({ id: "a1", dueDate: "2026-11-05", paidAmount: 1000, payments: [{ date: "2026-12-02T09:00:00", amount: 1000 }] }),
    bill({ id: "a2", dueDate: "2026-12-05", paidAmount: 300, payments: [{ date: "2026-12-06T09:00:00", amount: 300 }] }),
    bill({ id: "b1", payeeId: "p2", creditor: "Bia", dueDate: "2026-12-20", totalAmount: 200 }),
    bill({ id: "x1", payeeId: "removida", creditor: "Caio", dueDate: "2026-12-01", totalAmount: 50 }),
    { id: "luz", creditor: "Celesc", category: "Moradia", totalAmount: 285, paidAmount: 0, dueDate: "2026-12-01" },
  ];

  it("resume uma pessoa: falta pagar, atrasos, pago no mês e ordem", () => {
    const summary = personSummary(ana, bills, "2026-12", now);
    expect(summary.pending).toBe(700);
    expect(summary.overdue).toBe(1);
    expect(summary.paidInMonth).toBe(1300);
    expect(summary.bills.map((b) => b.id)).toEqual(["a2", "a1"]);
  });

  it("totais da equipe incluem pessoa removida e ignoram outras categorias", () => {
    const totals = teamTotals([ana, bia], bills, "2026-12", now);
    expect(totals.pending).toBe(950);
    expect(totals.paidInMonth).toBe(1300);
    expect(totals.pendingPeople).toBe(3);
    expect(totals.overdue).toBe(2);
  });
});

describe("estado: migração e recorrência", () => {
  it("estado salvo antes da Equipe ganha categoria, people e payments", () => {
    const state = hydrate({ categories: { Moradia: ["Luz"] }, bills: [{ totalAmount: 10, paidAmount: 10 }] });
    expect(state.categories.Equipe).toEqual(["Funcionários", "Freelancers"]);
    expect(state.categories.Moradia).toEqual(["Luz"]);
    expect(state.people).toEqual([]);
    expect(state.bills[0]).toMatchObject({ payments: [], payeeId: null, paymentMethod: null });
  });

  it("estado novo já vem com Equipe e sem pessoas", () => {
    const state = createInitialState({ seeded: false });
    expect(state.categories.Equipe).toBeDefined();
    expect(state.people).toEqual([]);
  });

  it("normalizeBill preserva o vínculo com a pessoa e o histórico", () => {
    const payments = [{ date: "2026-12-05T10:00:00", amount: 5 }];
    expect(normalizeBill({ payeeId: "p1", paymentMethod: "pix", payments, totalAmount: 10 })).toMatchObject({
      payeeId: "p1",
      paymentMethod: "pix",
      payments,
    });
  });

  it("teamPaymentBill monta o pagamento da pessoa", () => {
    const bia = normalizePerson({ id: "p2", name: "Bia", kind: "freelancer" });
    expect(teamPaymentBill(bia, { amount: "250,00", dueDate: "2026-12-10", description: "Diária 10/12" })).toEqual({
      creditor: "Bia",
      category: "Equipe",
      subcategory: "Freelancers",
      totalAmount: 250,
      dueDate: "2026-12-10",
      notes: "Diária 10/12",
      payeeId: "p2",
      paymentMethod: "pix",
    });
  });

  it("applyRecurring cria os pagamentos uma vez só", () => {
    const now = new Date(2026, 11, 6, 12);
    const caio = normalizePerson({ id: "p3", name: "Caio", agreedAmount: 150, recurring: true, frequency: "daily", startDate: "2026-12-03" });
    const state = { ...createInitialState({ seeded: false }), people: [caio] };

    const next = applyRecurring(state, now);
    expect(next.bills.map((b) => b.dueDate).sort()).toEqual(["2026-12-03", "2026-12-04", "2026-12-07"]);
    expect(next.bills[0]).toMatchObject({ category: "Equipe", payeeId: "p3", totalAmount: 150, payments: [] });
    expect(next.people[0].generatedDates).toEqual(["2026-12-03", "2026-12-04", "2026-12-07"]);

    expect(applyRecurring(next, now)).toBe(next);
  });

  it("pagamento apagado não é recriado", () => {
    const now = new Date(2026, 11, 6, 12);
    const caio = normalizePerson({ id: "p3", name: "Caio", agreedAmount: 150, recurring: true, frequency: "daily", startDate: "2026-12-03" });
    const generated = applyRecurring({ ...createInitialState({ seeded: false }), people: [caio] }, now);
    const deleted = { ...generated, bills: [] };
    expect(applyRecurring(deleted, now)).toBe(deleted);
  });
});

describe("mergePerson · edição do cadastro", () => {
  const now = new Date(2026, 11, 6, 12);
  const old = normalizePerson({ id: "p1", name: "Ana", startDate: "2026-10-01", generatedDates: ["2026-10-05"] });

  it("ligar a recorrência começa a contar de hoje, sem retroativo", () => {
    const merged = mergePerson(old, { recurring: true, frequency: "daily", agreedAmount: 100 }, now);
    expect(merged.startDate).toBe("2026-12-06");
    expect(dueRecurringPayments([merged], now).map((p) => p.dueDate)).toEqual(["2026-12-07"]);
  });

  it("trocar a frequência também recomeça de hoje", () => {
    const monthly = normalizePerson({ ...old, recurring: true, frequency: "monthly" });
    expect(mergePerson(monthly, { frequency: "weekly" }, now).startDate).toBe("2026-12-06");
  });

  it("editar outros dados mantém início, id e vencimentos gerados", () => {
    const monthly = normalizePerson({ ...old, recurring: true });
    const merged = mergePerson(monthly, { id: "outro", phone: "48 99999-0000", generatedDates: [] }, now);
    expect(merged).toMatchObject({ id: "p1", startDate: "2026-10-01", generatedDates: ["2026-10-05"], phone: "48 99999-0000" });
  });
});

describe("mergePerson · reativação", () => {
  it("reativar quem estava pausado não cobra o período parado", () => {
    const now = new Date(2026, 11, 6, 12);
    const paused = normalizePerson({ id: "p1", name: "Caio", recurring: true, frequency: "daily", agreedAmount: 100, active: false, startDate: "2026-10-01" });
    const merged = mergePerson(paused, { active: true }, now);
    expect(merged.startDate).toBe("2026-12-06");
  });
});

describe("Secretário local · equipe", () => {
  const snapshot = { monthKey: "2026-12", bills: [], expenses: [], billsRemaining: 0, expensesTotal: 0, billsPaid: 0, openBills: [], overdueCount: 0 };
  const buckets = { income: 0, essentials: 0, wants: 0, debt: 0, savings: 0 };
  const plain = (text) => String(text).replace(/\u00a0/g, " ");

  it("responde quanto falta pagar e para quem", () => {
    const ana = normalizePerson({ id: "p1", name: "Ana" });
    const bills = [
      bill({ id: "a1", dueDate: "2026-12-05", totalAmount: 1500 }),
      bill({ id: "a2", dueDate: "2026-11-05", totalAmount: 1500, paidAmount: 1500 }),
    ];
    const answer = plain(localAnswer({ message: "quanto falta pagar pra equipe?", snapshot, buckets, state: { cards: [], people: [ana], bills } }));
    expect(answer).toContain("R$ 1.500,00");
    expect(answer).toContain("Ana");
  });

  it("sem ninguém cadastrado explica como começar", () => {
    const answer = localAnswer({ message: "quanto devo aos funcionários?", snapshot, buckets, state: { cards: [], people: [], bills: [] } });
    expect(answer).toContain("Equipe");
    expect(answer).toMatch(/ningu[eé]m cadastrad/i);
  });

  it("equipe em dia diz que está em dia", () => {
    const ana = normalizePerson({ id: "p1", name: "Ana" });
    const answer = localAnswer({ message: "como está o pagamento dos freelas?", snapshot, buckets, state: { cards: [], people: [ana], bills: [] } });
    expect(answer).toMatch(/em dia/i);
  });
});

describe("correções da revisão", () => {
  const now = new Date(2026, 11, 6, 12);

  it.each([
    [{ frequency: "weekly", weekday: 5 }, { weekday: 1 }],
    [{ frequency: "monthly", paymentDay: 5 }, { paymentDay: 1 }],
    [{ frequency: "daily", weekdays: [1, 2, 3, 4, 5] }, { weekdays: [1, 2, 3, 4, 5, 6] }],
  ])("mudar o dia da regra (%s → %s) não cria pagamentos retroativos", (rule, patch) => {
    const person = normalizePerson({ id: "p1", name: "Ana", recurring: true, agreedAmount: 100, startDate: "2026-10-01", ...rule });
    const merged = mergePerson(person, patch, now);
    expect(merged.startDate).toBe("2026-12-06");
    expect(dueRecurringPayments([merged], now).every((p) => p.dueDate >= "2026-12-06")).toBe(true);
  });

  it("baixa em boleto antigo com pagamento parcial mantém o valor anterior no histórico", () => {
    const paid = applyPayment(bill({ paidAmount: 50, payments: undefined }), 30, new Date(2026, 11, 5, 10));
    expect(paid.payments).toEqual([
      { date: null, amount: 50 },
      { date: "2026-12-05T10:00:00", amount: 30 },
    ]);
    expect(paymentHistory(paid).reduce((s, p) => s + p.amount, 0)).toBe(80);
  });

  it("pruneFutureAutoPayments tira só os automáticos futuros e não pagos da pessoa", () => {
    const bills = [
      bill({ id: "fut", dueDate: "2026-12-10", autoGenerated: true }),
      bill({ id: "hoje", dueDate: "2026-12-06", autoGenerated: true }),
      bill({ id: "pago", dueDate: "2026-12-11", autoGenerated: true, paidAmount: 100 }),
      bill({ id: "manual", dueDate: "2026-12-12" }),
      bill({ id: "outra", dueDate: "2026-12-10", autoGenerated: true, payeeId: "p2" }),
    ];
    expect(pruneFutureAutoPayments(bills, "p1", now).map((b) => b.id)).toEqual(["hoje", "pago", "manual", "outra"]);
  });

  it("pessoa removida com pendência conta em 'pessoas com Pix pendente'", () => {
    const ana = normalizePerson({ id: "p1", name: "Ana" });
    const totals = teamTotals([ana], [bill({ id: "x", payeeId: "removida", creditor: "Caio", totalAmount: 50 })], "2026-12", now);
    expect(totals.pendingPeople).toBe(1);
  });

  it("isTeamBill reconhece categoria Equipe ou vínculo com pessoa", () => {
    expect(isTeamBill({ category: "Equipe" })).toBe(true);
    expect(isTeamBill({ category: "Moradia", payeeId: "p1" })).toBe(true);
    expect(isTeamBill({ category: "Moradia" })).toBe(false);
  });

  it("pergunta com 'equipe' mas sem pagamento não vira resposta da equipe", () => {
    const snapshot = { monthKey: "2026-12", bills: [], expenses: [], billsRemaining: 0, expensesTotal: 0, billsPaid: 0, openBills: [], overdueCount: 0 };
    const answer = localAnswer({ message: "quanto gastei de almoço com a equipe?", snapshot, buckets: { income: 0 }, state: { cards: [], people: [], bills: [] } });
    expect(answer).not.toMatch(/ningu[eé]m cadastrad/i);
  });
});

describe("baixa com comprovante", () => {
  it("guarda o id do comprovante na baixa", () => {
    const bill = { id: "b", totalAmount: 100, paidAmount: 0, payments: [] };
    const paid = applyPayment(bill, 100, new Date(2026, 11, 6, 10, 0), { receiptId: "rcp-1" });
    expect(paid.payments.at(-1)).toMatchObject({ amount: 100, receiptId: "rcp-1" });
  });
});
