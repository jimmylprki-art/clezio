import { describe, expect, it } from "vitest";
import { buildArchive, filterArchive, groupByMonth, receiptFileName } from "../receiptArchive.js";

const bills = [
  {
    id: "b1",
    creditor: "Enel Energia",
    category: "Moradia",
    dueDate: "2026-12-10",
    photoId: "rcp-foto",
    payments: [
      { date: "2026-12-09T10:00:00", amount: 100, receiptId: "rcp-1", paidWith: "Nubank" },
      { date: "2026-12-11T10:00:00", amount: 145.9, receiptId: "rcp-2" },
      { date: "2026-12-12T10:00:00", amount: 10, noReceipt: "pago em dinheiro" },
    ],
  },
  { id: "b2", creditor: "Condomínio", category: "Moradia", dueDate: "2026-11-05", payments: [{ date: "2026-11-05", amount: 800, receiptId: "rcp-3" }] },
];
const receivables = [{ id: "r1", creditor: "João", category: "João me deve", dueDate: "2026-12-01", payments: [{ date: "2026-12-02", amount: 500, receiptId: "rcp-4" }] }];

describe("arquivo de comprovantes", () => {
  it("junta baixas e recebimentos, ignora baixa sem comprovante, mais novo primeiro", () => {
    const list = buildArchive({ bills, receivables });
    expect(list.map((e) => e.receiptId)).toEqual(["rcp-2", "rcp-1", "rcp-4", "rcp-3"]);
    expect(list.find((e) => e.receiptId === "rcp-4").direction).toBe("receive");
    expect(list.find((e) => e.receiptId === "rcp-1")).toMatchObject({ amount: 100, date: "2026-12-09", paidWith: "Nubank", orphan: false });
  });

  it("traz do servidor o comprovante de conta apagada e não repete nem mostra foto da conta", () => {
    const serverItems = [
      { id: "rcp-1", createdAt: "2026-12-09T10:00:00Z", meta: { creditor: "Enel" } },
      { id: "rcp-foto", createdAt: "2026-12-01T00:00:00Z" },
      { id: "rcp-x", createdAt: "2026-12-20T10:00:00Z", meta: { kind: "photo" } },
      { id: "rcp-old", createdAt: "2026-10-03T12:00:00Z", meta: { creditor: "Vivo", amount: 99.9, date: "2026-10-03" } },
      { id: "rcp-nometa", createdAt: "2026-09-01T12:00:00Z" },
    ];
    const list = buildArchive({ bills, receivables, serverItems });
    expect(list.filter((e) => e.receiptId === "rcp-1")).toHaveLength(1);
    expect(list.some((e) => e.receiptId === "rcp-foto" || e.receiptId === "rcp-x")).toBe(false);
    expect(list.find((e) => e.receiptId === "rcp-old")).toMatchObject({ creditor: "Vivo", amount: 99.9, orphan: true });
    expect(list.find((e) => e.receiptId === "rcp-nometa")).toMatchObject({ creditor: "Comprovante sem conta", date: "2026-09-01" });
  });

  it("busca por nome, categoria ou valor e filtra por mês; agrupa com totais", () => {
    const list = buildArchive({ bills, receivables });
    expect(filterArchive(list, { query: "condominio" }).map((e) => e.receiptId)).toEqual(["rcp-3"]);
    expect(filterArchive(list, { query: "145,90" }).map((e) => e.receiptId)).toEqual(["rcp-2"]);
    expect(filterArchive(list, { month: "2026-12" })).toHaveLength(3);
    const groups = groupByMonth(list);
    expect(groups.map((g) => g.month)).toEqual(["2026-12", "2026-11"]);
    expect(groups[0]).toMatchObject({ paid: 245.9, received: 500 });
  });

  it("nome do arquivo com data, nome e valor", () => {
    expect(receiptFileName({ creditor: "Condomínio/Bloco A", date: "2026-11-05", amount: 800 })).toBe("2026-11-05 CondominioBloco A 800,00.jpg");
  });
});
