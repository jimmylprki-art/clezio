import { describe, expect, it } from "vitest";
import { billProgress, billRemaining, billStatus, budgetBuckets, canIBuy, recommendCard } from "../finance.js";

const bill = (overrides = {}) => ({
  id: "b1",
  creditor: "Celesc",
  category: "Moradia",
  subcategory: "Luz",
  totalAmount: 300,
  paidAmount: 0,
  dueDate: "2026-11-20",
  ...overrides,
});

describe("boletos", () => {
  it("deriva o status do saldo, não de um campo gravado", () => {
    expect(billStatus(bill())).toBe("pending");
    expect(billStatus(bill({ paidAmount: 100 }))).toBe("partial");
    expect(billStatus(bill({ paidAmount: 300 }))).toBe("paid");
  });

  it("nunca deixa saldo negativo quando a baixa passa do total", () => {
    expect(billRemaining(bill({ paidAmount: 450 }))).toBe(0);
  });

  it("calcula o progresso entre 0 e 1", () => {
    expect(billProgress(bill({ paidAmount: 150 }))).toBeCloseTo(0.5);
    expect(billProgress(bill({ paidAmount: 999 }))).toBe(1);
  });
});

describe("otimizador de cartão", () => {
  const cards = [
    { id: "a", name: "Cheio", limit: 1000, used: 900, closingDay: 10, dueDay: 17 },
    { id: "b", name: "Vazio", limit: 1000, used: 100, closingDay: 5, dueDay: 12 },
  ];

  it("escolhe o cartão que fica com a menor utilização", () => {
    expect(recommendCard(cards, 100).best.id).toBe("b");
  });

  it("não recomenda cartão sem limite disponível", () => {
    const result = recommendCard([cards[0]], 500);
    expect(result.best).toBeNull();
    expect(result.fits).toBe(false);
  });

  it("desempata pelo maior prazo até o fechamento", () => {
    const tied = [
      { id: "cedo", name: "Cedo", limit: 1000, used: 0, closingDay: 22, dueDay: 29 },
      { id: "tarde", name: "Tarde", limit: 1000, used: 0, closingDay: 28, dueDay: 5 },
    ];
    const from = new Date(2026, 10, 20, 12);
    expect(recommendCard(tied, 100, from).best.id).toBe("tarde");
  });
});

describe("termômetro 50/30/20", () => {
  const snapshot = {
    monthKey: "2026-11",
    bills: [{ category: "Moradia", totalAmount: 1000, paidAmount: 1000 }],
    expenses: [
      { category: "Alimentação", amount: 500 },
      { category: "Lazer", amount: 300 },
    ],
    billsTotal: 1000,
    billsPaid: 1000,
    billsRemaining: 0,
    expensesTotal: 800,
    openBills: [],
    overdueCount: 0,
    openCount: 0,
    nextBill: null,
  };

  it("separa essenciais, desejos e sobra sobre a renda", () => {
    const buckets = budgetBuckets(snapshot, 5000);
    expect(buckets.essentials).toBe(1500);
    expect(buckets.wants).toBe(300);
    expect(buckets.savings).toBe(3200);
    expect(buckets.hasIncome).toBe(true);
  });

  it("sem renda informada, não inventa sobra", () => {
    const buckets = budgetBuckets(snapshot, 0);
    expect(buckets.hasIncome).toBe(false);
    expect(buckets.savings).toBe(0);
  });

  it("dívida de cartão não entra em essenciais nem em desejos", () => {
    const withDebt = {
      ...snapshot,
      bills: [{ category: "Cartão de Crédito", totalAmount: 400, paidAmount: 400 }],
    };
    const buckets = budgetBuckets(withDebt, 2000);
    expect(buckets.debt).toBe(400);
    // sobram só os R$ 500 de Alimentação como essencial
    expect(buckets.essentials).toBe(500);
    expect(buckets.wants).toBe(300);
  });
});

describe("decisão de compra (canIBuy)", () => {
  const snapshot = {
    monthKey: "2026-11",
    bills: [{ category: "Moradia", totalAmount: 1000, paidAmount: 1000 }],
    expenses: [{ category: "Alimentação", amount: 500 }],
    billsTotal: 1000,
    billsPaid: 1000,
    billsRemaining: 0,
    expensesTotal: 500,
    openBills: [],
    overdueCount: 0,
    openCount: 0,
    nextBill: null,
  };

  it("cabe quando a compra cabe na renda livre", () => {
    const result = canIBuy(200, snapshot, 2000);
    expect(result.fits).toBe(true);
    expect(result.available).toBe(1500);
    expect(result.shortfall).toBe(0);
  });

  it("não cabe quando a compra estoura a renda", () => {
    const result = canIBuy(2000, snapshot, 2000);
    expect(result.fits).toBe(false);
    expect(result.shortfall).toBe(500);
  });

  it("considera boletos em aberto como compromisso", () => {
    const withOpen = { ...snapshot, billsRemaining: 1200, expensesTotal: 500 };
    const result = canIBuy(100, withOpen, 2000);
    // compromissos = 1700, +100 = 1800 <= 2000 -> cabe
    expect(result.fits).toBe(true);
    expect(result.committed).toBe(1700);
  });

  it("respeita a meta da categoria", () => {
    const result = canIBuy(100, snapshot, 2000, "Alimentação", { Alimentação: 500 });
    // já gastou 500, meta 500 -> +100 estoura
    expect(result.fits).toBe(false);
    expect(result.budgetOk).toBe(false);
    expect(result.budgetRemaining).toBe(0);
  });

  it("sem renda informada não bloqueia, mas avisa", () => {
    const result = canIBuy(100, snapshot, 0);
    expect(result.fits).toBe(true);
    expect(result.available).toBeNull();
    expect(result.reason).toContain("Sem renda");
  });
});
