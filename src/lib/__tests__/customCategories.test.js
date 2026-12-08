import { describe, expect, it } from "vitest";
import {
  categoryNameError,
  cleanExtra,
  formatFieldValue,
  normalizeCustomCategory,
  normalizeReceivable,
} from "../customCategories.js";
import { brl } from "../format.js";

describe("categorias personalizadas", () => {
  it("normaliza nome, tipo e campos (sem campo vazio, tipo desconhecido vira texto)", () => {
    const cat = normalizeCustomCategory({
      name: "  Fulano   me deve ",
      direction: "receive",
      fields: [{ label: "Telefone", type: "phone" }, { label: "", type: "text" }, { label: "Parcelas", type: "xyz" }],
    });
    expect(cat).toMatchObject({ name: "Fulano me deve", direction: "receive" });
    expect(cat.fields.map((f) => [f.label, f.type])).toEqual([["Telefone", "phone"], ["Parcelas", "text"]]);
    expect(normalizeCustomCategory({ name: "Casa" }).direction).toBe("pay");
  });

  it("não deixa repetir nome (sem ligar para maiúscula), mas deixa manter o próprio", () => {
    const taken = ["Moradia", "Contas de casa"];
    expect(categoryNameError("contas DE casa", taken)).toMatch(/Já existe/);
    expect(categoryNameError("Contas de casa", taken, "Contas de casa")).toBe("");
    expect(categoryNameError("   ", taken)).toMatch(/nome/);
    expect(categoryNameError("Comércio", taken)).toBe("");
  });

  it("guarda só os campos da categoria, no tipo certo", () => {
    const fields = [
      { id: "a", label: "Valor da parcela", type: "money" },
      { id: "b", label: "Pago em dinheiro", type: "bool" },
      { id: "c", label: "Obs", type: "text" },
    ];
    expect(cleanExtra(fields, { a: "1.234,50", b: "on", c: "", z: "fora" })).toEqual({ a: 1234.5, b: true });
    expect(formatFieldValue(fields[0], 1234.5, brl)).toMatch(/1\.234,50/);
    expect(formatFieldValue({ type: "date" }, "2026-12-09", brl)).toBe("09/12/2026");
    expect(formatFieldValue(fields[1], false, brl)).toBe("Não");
  });

  it("valor a receber tem o formato de um boleto", () => {
    const rec = normalizeReceivable({ creditor: "João", totalAmount: "500", dueDate: "2026-12-20", customCategoryId: "c1" });
    expect(rec).toMatchObject({ creditor: "João", totalAmount: 500, paidAmount: 0, dueDate: "2026-12-20", customCategoryId: "c1" });
    expect(rec.id).toMatch(/^rec/);
  });
});
