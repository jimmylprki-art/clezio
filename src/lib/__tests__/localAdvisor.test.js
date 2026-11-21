import { describe, expect, it } from "vitest";
import { classify, localAnswer, parseAmount, parseEntry } from "../localAdvisor.js";

const cards = [
  { id: "card-1", name: "Nubank Ultravioleta", bank: "Nu Pagamentos" },
  { id: "card-2", name: "Itaú Click Platinum", bank: "Banco Itaú" },
];

/** Intl usa espaço não separável (U+00A0) em "R$ 1,00"; normaliza para comparar. */
const plain = (text) => String(text).replace(/\u00a0/g, " ");

describe("parseAmount", () => {
  it("entende os formatos brasileiros", () => {
    expect(parseAmount("R$ 1.234,56")).toBe(1234.56);
    expect(parseAmount("gastei 42,90")).toBe(42.9);
    expect(parseAmount("50 reais")).toBe(50);
    expect(parseAmount("sem valor")).toBeNull();
  });
});

describe("classify", () => {
  it("acha categoria e subcategoria pelas palavras", () => {
    expect(classify("supermercado koch")).toEqual({ category: "Alimentação", subcategory: "Mercado" });
    expect(classify("conta de energia celesc")).toEqual({ category: "Moradia", subcategory: "Luz" });
    expect(classify("netflix")).toEqual({ category: "Lazer", subcategory: "Streaming / Assinaturas" });
  });
});

describe("parseEntry", () => {
  it("monta um gasto com valor, cartão e data de ontem", () => {
    const entry = parseEntry("gastei 42,90 no mercado no nubank ontem", { cards });
    expect(entry.kind).toBe("expense");
    expect(entry.amount).toBe(42.9);
    expect(entry.category).toBe("Alimentação");
    expect(entry.cardName).toBe("Nubank Ultravioleta");
    expect(entry.description).toBe("mercado");

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(entry.date.slice(0, 10)).toBe(
      `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`,
    );
  });

  it("reconhece boleto com vencimento", () => {
    const entry = parseEntry("conta de luz 285,50 vence dia 25");
    expect(entry.kind).toBe("bill");
    expect(entry.amount).toBe(285.5);
    expect(entry.category).toBe("Moradia");
    expect(entry.dueDate).toMatch(/-25$/);
  });

  it("não inventa valor quando não há número", () => {
    expect(parseEntry("paguei o mercado").amount).toBe(0);
  });
});

describe("localAnswer", () => {
  const snapshot = {
    monthKey: "2026-11",
    bills: [{ id: "b1", creditor: "Fatura", totalAmount: 10000, paidAmount: 3000, dueDate: "2026-11-20" }],
    expenses: [
      { description: "Mercado", amount: 600, category: "Alimentação" },
      { description: "Mercado", amount: 200, category: "Alimentação" },
    ],
    billsTotal: 10000,
    billsPaid: 3000,
    billsRemaining: 7000,
    expensesTotal: 800,
    openBills: [{ creditor: "Fatura", totalAmount: 10000, paidAmount: 3000, dueDate: "2026-11-20" }],
    overdueCount: 0,
    openCount: 1,
    nextBill: null,
  };
  const buckets = {
    income: 5000,
    essentials: 1400,
    wants: 0,
    debt: 3000,
    savings: 600,
    hasIncome: true,
    buckets: [],
  };

  it("responde onde o dinheiro foi com os números do mês", () => {
    const answer = localAnswer({ promptId: "where-money-goes", snapshot, buckets, state: { cards: [] } });
    expect(plain(answer)).toContain("R$ 800,00");
    expect(answer).toContain("Alimentação");
  });

  it("aponta cobrança repetida", () => {
    const answer = localAnswer({ promptId: "duplicate-radar", snapshot, buckets, state: { cards: [] } });
    expect(answer).toContain("2x");
  });

  it("propõe plano de quitação com o saldo real", () => {
    const answer = localAnswer({ promptId: "debt-plan", snapshot, buckets, state: { cards: [] } });
    expect(plain(answer)).toContain("R$ 7.000,00");
  });

  it("recusa inventar a Selic sem a IA", () => {
    const answer = localAnswer({ promptId: "investment-sim", snapshot, buckets, state: { cards: [] } });
    expect(answer.toLowerCase()).toContain("não vou inventar");
  });
});
