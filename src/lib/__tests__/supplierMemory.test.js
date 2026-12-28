import { describe, expect, it } from "vitest";
import { applyPayment } from "../finance.js";
import { knownBanks, lastCategoryFor, sameSupplier, searchBills } from "../supplierMemory.js";
import { normalizeBill } from "../../state/initialState.js";

const tree = { Fornecedores: ["Mercadorias"], Moradia: ["Luz"], Alimentação: ["Mercado"] };
const bill = (id, creditor, totalAmount, dueDate, extra = {}) => normalizeBill({ id, creditor, totalAmount, dueDate, category: "Fornecedores", subcategory: "Mercadorias", ...extra });
const paid = applyPayment(bill("p", "Pão do Alemão", 120, "2026-12-01"), 120, new Date(2026, 11, 2), { receiptId: "r", paidWith: " Sicredi " });
const bills = [
  bill("s2", "SEGALAS ALIMENTOS LTDA", 480.09, "2026-12-05"),
  bill("s1", "Segalas Alimentos", 341.89, "2026-11-25", { category: "Alimentação", subcategory: "Mercado" }),
  bill("c", "Celesc Distribuição Cx 02", 886.87, "2027-05-11", { category: "Moradia", subcategory: "Luz" }),
  paid,
];
const ids = (query) => searchBills(bills, query).map((b) => b.id);

describe("categoria do fornecedor", () => {
  it("repete a do último cadastro, mesmo com o nome escrito diferente", () => {
    expect(lastCategoryFor(bills, "Segalas", tree)).toEqual({ category: "Fornecedores", subcategory: "Mercadorias" });
    expect(lastCategoryFor(bills, "CELESC", tree)).toEqual({ category: "Moradia", subcategory: "Luz" });
  });
  it("não confunde fornecedores parecidos nem usa categoria apagada", () => {
    expect(sameSupplier("Vale Verde Distribuidora de Carnes", "Verde Gás")).toBe(false);
    expect(sameSupplier("Distribuidora Ltda", "Comércio Ltda")).toBe(false);
    expect(lastCategoryFor(bills, "Celesc", { Fornecedores: [] })).toBeNull();
    expect(lastCategoryFor(bills, "", tree)).toBeNull();
  });
});

describe("busca", () => {
  it("por nome, com o mais atrasado primeiro", () => expect(ids("segalas")).toEqual(["s1", "s2"]));
  it("por valor, inteiro ou com centavos", () => {
    expect(ids("480,09")).toEqual(["s2"]);
    expect(ids("886")).toEqual(["c"]);
    expect(ids("R$ 480,10")).toEqual([]);
  });
  it("por data, em qualquer mês", () => {
    expect(ids("11/05")).toEqual(["c"]);
    expect(ids("5/12/2026")).toEqual(["s2"]);
    expect(ids("05/12/2025")).toEqual([]);
  });
  it("acha o boleto pago pelo banco", () => expect(ids("sicredi")).toEqual(["p"]));
  it("vazio ou só símbolos não traz nada", () => expect([...ids(" "), ...ids("--")]).toEqual([]));
});

it("lembra os bancos usados, sem repetir", () => {
  const again = applyPayment(bill("q", "X", 10, "2026-12-03"), 10, new Date(2026, 11, 3), { paidWith: "sicredi" });
  expect(paid.payments[0].paidWith).toBe("Sicredi");
  expect(knownBanks([paid, again])).toEqual(["sicredi"]);
});
