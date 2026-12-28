import { describe, expect, it, vi } from "vitest";
import { dueEventSteps, eventAlarms, normalizeEvent, parseEvent } from "../events.js";
import { applyPayment, applyCardPayment } from "../finance.js";
import { installmentBills, installmentDates, isWeekend, resolveDates } from "../installments.js";
import { billInterest, interestSummary } from "../interest.js";
import { barcodeFromText, isPdf } from "../pdf.js";
import { checkPin, makePin, normalizePin } from "../pin.js";
import { plannedAlarms } from "../scheduledAlarms.js";
import { entryFromText, isEntryText, spokenCategory } from "../voiceEntry.js";
import { findDuplicateBill } from "../duplicates.js";
import { createInitialState, hydrate, normalizeBill, normalizeCard } from "../../state/initialState.js";

const NOW = new Date(2026, 11, 7, 9, 40); // segunda, 07/12/2026

describe("compromisso por frase", () => {
  const cases = [
    ["Dentista 13 janeiro .", "Dentista", "2027-01-13", ""],
    ["marcar dentista dia 13 de janeiro às 14h", "Dentista", "2027-01-13", "14:00"],
    ["reunião com o contador amanhã às 9:30", "Reunião com o contador", "2026-12-08", "09:30"],
    ["consulta 10/12 3h da tarde", "Consulta", "2026-12-10", "15:00"],
    ["me lembra da vacina na sexta", "Vacina", "2026-12-11", ""],
  ];
  it.each(cases)("%s", (text, title, date, time) => expect(parseEvent(text, NOW)).toEqual({ title, date, time }));
  it.each(["dentista 200 reais dia 13", "quanto gastei no dentista?", "gastei 42,90 no mercado", "dentista", "consulta 31/02", "boleto dia 10"])("não é compromisso: %s", (text) =>
    expect(parseEvent(text, NOW)).toBeNull(),
  );
});

describe("avisos do compromisso", () => {
  const event = normalizeEvent({ id: "d", title: "Dentista", date: "2027-01-13", time: "14:00" });
  it("3 dias antes, 1 dia antes e 1 hora antes", () => {
    expect(eventAlarms(event).map(({ at }) => at.toString().slice(4, 21))).toEqual(["Jan 10 2027 09:30", "Jan 12 2027 09:30", "Jan 13 2027 13:00"]);
  });
  it("entram na fila mesmo com 15 contas atrasadas", () => {
    const bills = Array.from({ length: 15 }, (_, i) => normalizeBill({ id: `b${i}`, creditor: "X", totalAmount: 10, dueDate: "2026-12-01" }));
    const plan = plannedAlarms({ bills, events: [event] }, NOW);
    expect(plan.filter((a) => a.title === "Compromisso: Dentista")).toHaveLength(3);
    expect(plan.length).toBeLessThanOrEqual(60);
    expect(new Set(plan.map((a) => a.id)).size).toBe(plan.length);
  });
  it("com o app aberto, cada etapa avisa uma vez", () => {
    const day = new Date(2027, 0, 12, 10);
    expect(dueEventSteps([event], day)[0].steps).toEqual([3, 1]);
    expect(dueEventSteps([{ ...event, alertsSent: { 3: "x", 1: "x" } }], day)).toEqual([]);
    expect(dueEventSteps([event], new Date(2027, 0, 14, 10))).toEqual([]);
  });
});

describe("gasto falado", () => {
  const customCategories = [
    { id: "c", name: "Contas de casa", direction: "pay" },
    { id: "x", name: "Contas do xis", direction: "pay" },
    { id: "j", name: "James me deve", direction: "receive" },
  ];
  const tree = { "Contas de casa": ["Luz"], "Contas do xis": [], Alimentação: ["Mercado"] };
  const entry = (text) => entryFromText(text, { cards: [], customCategories, categoryTree: tree });
  it("reconhece lançamento e deixa pergunta para a conversa", () => {
    for (const text of ["gastei 42,90 no mercado", "conta de casa luz 200 dia 10", "boleto do x 300 reais"]) expect(isEntryText(text)).toBe(true);
    for (const text of ["quanto gastei no mercado", "gastei 50 no mercado?", "posso comprar 350,00", "James me deve 50 reais", "paguei o boleto", "apaga o boleto de 300"]) expect(isEntryText(text)).toBe(false);
  });
  it("vai para a pasta certa", () => {
    expect(entry("conta de casa luz 200 dia 10")).toMatchObject({ kind: "bill", category: "Contas de casa", subcategory: "Luz", amount: 200, creditor: "luz" });
    expect(entry("boleto do X distribuidora 300 reais")).toMatchObject({ category: "Contas do xis", amount: 300, creditor: "distribuidora" });
    expect(entry("gastei 42,90 no mercado")).toMatchObject({ kind: "expense", category: "Alimentação", amount: 42.9 });
    expect(spokenCategory("gastei 20 no xiscoito", customCategories)).toBeNull();
  });
});

describe("parcelas", () => {
  it("12 meses, com dia 31 ajustado", () => {
    expect(installmentDates("2026-12-31", 3)).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(installmentDates("2026-12-10", "")).toEqual(["2026-12-10"]);
    expect(installmentDates("2026-12-10", 99)).toHaveLength(60);
    expect(isWeekend("2026-12-12")).toBe(true);
  });
  it("data mudada à mão vale e só a primeira leva o código", () => {
    const dates = resolveDates({ count: "3", dates: { 1: "2027-01-11" } }, "2026-12-10");
    const bills = installmentBills({ creditor: "Prefeitura", totalAmount: 50, barcode: "123" }, dates).map((b, i) => normalizeBill({ ...b, id: String(i) }));
    expect(bills.map((b) => [b.dueDate, b.barcode, b.installment.number])).toEqual([["2026-12-10", "123", 1], ["2027-01-11", "", 2], ["2027-02-10", "", 3]]);
    expect(findDuplicateBill(bills.slice(0, 1), bills[1])).toBeNull();
    expect(installmentBills({ creditor: "A" }, ["2026-12-10"])[0].installment).toBeUndefined();
  });
});

describe("juros", () => {
  it("soma boletos e cartões, por mês e no total", () => {
    const bill = applyPayment(normalizeBill({ id: "a", creditor: "Celesc", totalAmount: 100, dueDate: "2026-11-01" }), 100, new Date(2026, 11, 2), { receiptAmount: 108.5 });
    const card = applyCardPayment(normalizeCard({ id: "c", name: "Nu", limit: 500, used: 50 }), 50, new Date(2026, 10, 2), { receiptAmount: 53 });
    expect(billInterest(bill)).toBe(8.5);
    expect(interestSummary({ bills: [bill], cards: [card] }, "2026-12")).toMatchObject({ month: 8.5, total: 11.5, cards: { total: 3 } });
  });
  it("baixa parcial com comprovante igual não vira juros", () => {
    expect(billInterest(applyPayment(normalizeBill({ id: "b", totalAmount: 100 }), 40, NOW, { receiptAmount: 40 }))).toBe(0);
  });
});

describe("senha do app", () => {
  it("guarda só o resumo, confere e espera depois de 5 erros", async () => {
    const pin = await makePin("4321");
    expect(JSON.stringify(pin)).not.toContain("4321");
    expect(normalizePin(pin)).toEqual(pin);
    expect(await checkPin("4321", pin, 1)).toBe(true);
    for (let i = 0; i < 5; i += 1) expect(await checkPin("0000", pin, 1)).toBe(false);
    await expect(checkPin("4321", pin, 2)).rejects.toThrow(/Espere 30/);
    expect(await checkPin("4321", pin, 40_000)).toBe(true);
    await expect(makePin("12")).rejects.toThrow(/4 a 8/);
  });
});

describe("PDF", () => {
  it("acha a linha digitável no texto e ignora número que não confere", () => {
    expect(barcodeFromText("Beneficiário X 00190.50095 40144.816069 06809.350314 3 37370000000100 Pagável")).toBe("00190500954014481606906809350314337370000000100");
    expect(barcodeFromText("00190.50095 40144.816069 06809.350314 3 37370000000101")).toBe("");
    expect(isPdf({ type: "", name: "Fatura.PDF" })).toBe(true);
  });
});

it("tudo o que é novo sobrevive a salvar e reabrir, e conta antiga abre sem erro", async () => {
  const pin = await makePin("1234");
  const base = createInitialState({ seeded: false });
  const saved = JSON.parse(JSON.stringify({
    ...base,
    events: [normalizeEvent({ id: "e", title: "Dentista", date: "2027-01-13" })],
    bills: [normalizeBill({ id: "b", totalAmount: 5, photoId: "rcp-1", installment: { number: 1, of: 2, group: "g" } })],
    settings: { ...base.settings, appName: "Finanças do Xis", hiddenParts: ["team", "nada"], bigText: true, pin, lockOnOpen: true },
  }));
  const back = hydrate(saved);
  expect(back.events[0].title).toBe("Dentista");
  expect(back.bills[0]).toMatchObject({ photoId: "rcp-1", installment: { number: 1, of: 2 } });
  expect(back.settings).toMatchObject({ appName: "Finanças do Xis", hiddenParts: ["team"], bigText: true, pin, lockOnOpen: true });
  const old = hydrate({ bills: [], settings: { income: 10 } });
  expect(old.events).toEqual([]);
  expect(old.settings).toMatchObject({ lockOnOpen: false, pin: null, hiddenParts: [] });
  vi.restoreAllMocks();
});
