import { describe, expect, it } from "vitest";
import { parseDebt, parseSpokenDate } from "../freeEntry.js";
import { isEntryText, isEntryWithoutAmount } from "../voiceEntry.js";
import { parseAmount, parseEntry } from "../localAdvisor.js";
import { debtCategoryFor } from "../customCategories.js";
import { invoiceAttached, invoiceOverdue, invoiceRequestsForPublish, invoiceRequiredFor, invoiceSkipped, pendingInvoices } from "../invoices.js";
import { plannedAlarms } from "../scheduledAlarms.js";
import { mergeRegistrations } from "../externalInbox.js";
import { mergePerson, normalizePerson } from "../team.js";
import { createInitialState, hydrate, normalizeBill } from "../../state/initialState.js";

const TODAY = new Date(2026, 11, 31, 18, 0); // quinta, 31/12/2026

describe("Secretário entende frase livre", () => {
  it.each(["50.00 gasolina iFood", "Gastei no mercado R$150", "gastei 42,90 no mercado", "mercado 80", "150 farmácia"])("lançamento: %s", (text) =>
    expect(isEntryText(text)).toBe(true),
  );
  it.each(["quanto gastei no mercado", "posso comprar 350,00", "150", "o que é 50 por cento", "James me deve 50 reais"])("não é lançamento: %s", (text) =>
    expect(isEntryText(text)).toBe(false),
  );
  it("frase de gasto sem valor pede só o valor", () => {
    expect(isEntryWithoutAmount("Gastei no mercado compram dia 31 de dezembro")).toBe(true);
    expect(isEntryWithoutAmount("gastei 20 no mercado")).toBe(false);
  });
  it("valor com ponto decimal e sem verbo", () => {
    const entry = parseEntry("50.00 gasolina iFood", { today: TODAY });
    expect(entry).toMatchObject({ kind: "expense", amount: 50, category: "Transporte" });
  });
  it("data por extenso nunca vira valor", () => {
    expect(parseAmount("Gastei no mercado 31 de dezembro")).toBeNull();
    expect(parseAmount("gastei 150 no mercado 31 de dezembro")).toBe(150);
  });
});

describe("data dita ou hoje", () => {
  it("sem data na frase: o gasto fica sem data (o app usa hoje)", () => {
    expect(parseEntry("gastei 150 no mercado", { today: TODAY }).date).toBeUndefined();
  });
  it.each([
    ["gastei 150 no mercado dia 28", "2026-12-28T12:00:00"],
    ["gastei 150 no mercado 28/12", "2026-12-28T12:00:00"],
    ["gastei 150 no mercado dia 28 de dezembro", "2026-12-28T12:00:00"],
  ])("gasto com data dita: %s", (text, date) => {
    const entry = parseEntry(text, { today: TODAY });
    expect(entry.kind).toBe("expense");
    expect(entry.date).toBe(date);
    expect(entry.dueDate).toBeUndefined();
  });
  it("datas no passado (gasto) e no futuro (vencimento)", () => {
    expect(parseSpokenDate("dia 5", TODAY)).toBe("2026-12-05");
    expect(parseSpokenDate("dia 5", TODAY, { past: false })).toBe("2027-01-05");
    expect(parseSpokenDate("5 de janeiro", TODAY)).toBe("2026-01-05");
    expect(parseSpokenDate("ontem", TODAY)).toBe("2026-12-30");
    expect(parseSpokenDate("sem data", TODAY)).toBeNull();
  });
  it("boleto continua com vencimento", () => {
    expect(parseEntry("conta de luz 285,50 vence dia 25", { today: TODAY })).toMatchObject({ kind: "bill", dueDate: "2027-01-25" });
  });
});

describe("dívida com qualquer nome", () => {
  it.each([
    ["o James me deve 50", "receive", "James", 50],
    ["Marcos me deve 20 reais", "receive", "Marcos", 20],
    ["Gastei no mercado R$150 James deve dia 31 de dezembro", "receive", "James", 150],
    ["gastei 150 no mercado james deve", "receive", "James", 150],
    ["emprestei 80 pra Maria", "receive", "Maria", 80],
    ["estou devendo 200 pro James", "pay", "James", 200],
    ["devo 100 ao Carlos Alberto", "pay", "Carlos Alberto", 100],
    ["a Ana me emprestou 300", "pay", "Ana", 300],
  ])("%s", (text, direction, person, amount) => {
    expect(parseDebt(text, TODAY)).toMatchObject({ direction, person, amount });
  });
  it("ditado que juntou 'me deve' ainda vale, e sem valor pede o valor", () => {
    expect(parseDebt("Gastei no mercado compram dia 31 de dezembro James Medef", TODAY)).toMatchObject({
      direction: "receive",
      person: "James",
      amount: 0,
      date: "2026-12-31",
    });
  });
  it("descrição e data saem da frase", () => {
    expect(parseDebt("Gastei no mercado R$150 James deve dia 31 de dezembro", TODAY)).toMatchObject({ description: "Mercado", date: "2026-12-31" });
    expect(parseDebt("Marcos me deve 20", TODAY).date).toBeNull();
  });
  it("pergunta não é dívida", () => {
    expect(parseDebt("quanto o James me deve?", TODAY)).toBeNull();
    expect(parseDebt("gastei 42,90 no mercado", TODAY)).toBeNull();
  });
  it("lança na categoria com o nome da pessoa, senão na padrão", () => {
    const cats = [
      { id: "a", name: "James me deve", direction: "receive" },
      { id: "b", name: "Me devem", direction: "receive" },
      { id: "c", name: "Contas de casa", direction: "pay" },
    ];
    expect(debtCategoryFor(cats, "receive", "James").id).toBe("a");
    expect(debtCategoryFor(cats, "receive", "Maria").id).toBe("b");
    expect(debtCategoryFor(cats, "pay", "James").id).toBe("c");
    expect(debtCategoryFor([], "pay", "James")).toBeNull();
  });
});

describe("nota fiscal de funcionário e freelancer", () => {
  const people = [normalizePerson({ id: "moto", name: "Zé Motoboy" }), normalizePerson({ id: "ana", name: "Ana", invoiceExempt: true })];
  const paid = (extra = {}) =>
    normalizeBill({ id: "b1", creditor: "Zé Motoboy", totalAmount: 500, paidAmount: 500, dueDate: "2026-12-29", payeeId: "moto", payments: [{ amount: 500, date: "2026-12-29T10:00:00" }], ...extra });

  it("cadastro guarda a exigência", () => {
    expect(people[0].requiresInvoice).toBe(true);
    expect(people[1].requiresInvoice).toBe(false);
    expect(invoiceRequiredFor(paid(), people)).toBe(true);
    expect(invoiceRequiredFor({ payeeId: "ana" }, people)).toBe(false);
  });
  it("vem ligada para funcionário e freelancer, inclusive nos cadastros antigos", () => {
    // Antes, todo cadastro era gravado com `requiresInvoice: false` sem ninguém escolher.
    for (const kind of ["employee", "freelancer"]) {
      expect(normalizePerson({ name: "X", kind, requiresInvoice: false }).requiresInvoice).toBe(true);
    }
    expect(normalizePerson({ name: "X", kind: "supplier" }).requiresInvoice).toBe(false);
    expect(normalizePerson({ name: "X", kind: "supplier", requiresInvoice: true }).requiresInvoice).toBe(true);
  });
  it("a dispensa continua depois de salvar, sincronizar e editar", () => {
    const again = normalizePerson(JSON.parse(JSON.stringify(people[1])));
    expect(again).toMatchObject({ invoiceExempt: true, requiresInvoice: false });
    expect(mergePerson(again, { phone: "47 9999" })).toMatchObject({ invoiceExempt: true, requiresInvoice: false });
    expect(mergePerson(again, { invoiceExempt: false }).requiresInvoice).toBe(true);
  });
  it("conta da Equipe sem pessoa ligada também exige; boleto comum não", () => {
    expect(invoiceRequiredFor({ category: "Equipe" }, people)).toBe(true);
    expect(invoiceRequiredFor({ category: "Equipe", payeeId: "apagado" }, people)).toBe(true);
    expect(invoiceRequiredFor({ category: "Equipe", payeeId: "ana" }, people)).toBe(false);
    expect(invoiceRequiredFor({ category: "Moradia" }, people)).toBe(false);
  });
  it("segunda parcela sem nota não recomeça o prazo da primeira", () => {
    expect(invoiceSkipped("x", new Date(2026, 11, 31), "2026-12-29").invoicePendingSince).toBe("2026-12-29");
  });
  it("pago sem NF fica pendente e cobra depois de 2 dias", () => {
    const bill = paid(invoiceSkipped("manda amanhã", new Date(2026, 11, 29, 10)));
    expect(bill.invoicePendingSince).toBe("2026-12-29");
    expect(pendingInvoices([bill])).toHaveLength(1);
    expect(invoiceOverdue(bill, new Date(2026, 11, 30, 10))).toBe(false);
    expect(invoiceOverdue(bill, TODAY)).toBe(true);
  });
  it("NF anexada tira a pendência", () => {
    const bill = paid({ ...invoiceSkipped("x", new Date(2026, 11, 29)), ...invoiceAttached("rcp-1", "link") });
    expect(bill.invoiceId).toBe("rcp-1");
    expect(bill.invoicePendingSince).toBeNull();
    expect(pendingInvoices([bill])).toHaveLength(0);
  });
  it("aviso diário a partir do 2º dia, até anexar", () => {
    const bill = paid(invoiceSkipped("x", new Date(2026, 11, 29)));
    const plan = plannedAlarms({ bills: [bill] }, new Date(2026, 11, 29, 8));
    const nags = plan.filter((alarm) => alarm.title.startsWith("Nota fiscal pendente"));
    expect(nags.length).toBeGreaterThan(5);
    expect(nags[0].at.getDate()).toBe(31);
    expect(plannedAlarms({ bills: [paid()] }, new Date(2026, 11, 29, 8)).some((a) => a.title.includes("Nota fiscal"))).toBe(false);
  });
  it("pedidos publicados no link levam só quem, quanto e quando", () => {
    const bill = paid(invoiceSkipped("x", new Date(2026, 11, 29)));
    expect(invoiceRequestsForPublish([bill])).toEqual([
      { id: "b1", payeeId: "moto", payeeName: "Zé Motoboy", amount: 500, paidAt: "2026-12-29", description: "" },
    ]);
  });
});

describe("cadastros enviados pelo link", () => {
  const base = { ...createInitialState({ seeded: false }), people: [normalizePerson({ id: "p1", name: "Zé Motoboy", kind: "employee", pixKey: "111" })] };
  it("pessoa nova entra no cadastro com a chave", () => {
    const { state, importedIds } = mergeRegistrations(base, [
      { id: "reg-1", kind: "freelancer", payeeId: null, name: "Ana Souza", pixKey: "ana@x.com", phone: "47 9999", document: "", submittedBy: "Marcos", createdAt: "2026-12-31T10:00:00Z" },
    ]);
    expect(importedIds).toEqual(["reg-1"]);
    const ana = state.people.find((p) => p.name === "Ana Souza");
    expect(ana).toMatchObject({ kind: "freelancer", pixKey: "ana@x.com", pixKeyType: "email", phone: "47 9999" });
  });
  it("chave diferente de quem já existe não troca sozinha", () => {
    const { state } = mergeRegistrations(base, [{ id: "reg-2", kind: "employee", payeeId: "p1", name: "Zé Motoboy", pixKey: "222", submittedBy: "Marcos", createdAt: "2026-12-31T10:00:00Z" }]);
    expect(state.people[0].pixKey).toBe("111");
    expect(state.keyChanges).toEqual([expect.objectContaining({ id: "reg-2", personId: "p1", oldKey: "111", pixKey: "222" })]);
    // repetido não duplica
    expect(mergeRegistrations(state, [{ id: "reg-2", kind: "employee", payeeId: "p1", name: "Zé Motoboy", pixKey: "222" }]).state.keyChanges).toHaveLength(1);
  });
  it("preenche o que estava em branco", () => {
    const empty = { ...base, people: [normalizePerson({ id: "p1", name: "Zé Motoboy", kind: "employee" })] };
    const { state } = mergeRegistrations(empty, [{ id: "reg-3", kind: "employee", payeeId: "p1", name: "Zé Motoboy", pixKey: "12345678901", phone: "47 8888" }]);
    expect(state.people[0]).toMatchObject({ pixKey: "12345678901", phone: "47 8888" });
    expect(state.keyChanges ?? []).toHaveLength(0);
  });
  it("estado salvo sem keyChanges continua abrindo", () => {
    expect(hydrate({ bills: [] }).keyChanges).toEqual([]);
  });
});

describe("conta não é pessoa", () => {
  it("tenho que pagar a luz não vira dívida", () => {
    expect(parseDebt("tenho que pagar a luz amanhã", TODAY)).toBeNull();
  });
});
