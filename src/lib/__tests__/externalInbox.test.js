import { describe, expect, it } from "vitest";
import { applyPayment } from "../finance.js";
import { billStatusUpdate, entryToBill, mergeImported, payeesForPublish, statusChanges } from "../externalInbox.js";
import { isTeamBill, normalizePerson, teamPaymentBill } from "../team.js";
import { createInitialState, hydrate, normalizeBill } from "../../state/initialState.js";

const entry = (extra = {}) => ({
  id: "ext-1",
  createdAt: "2026-12-06T16:30:00.000Z",
  submittedBy: "Marcos",
  kind: "supplier",
  payeeId: null,
  payeeName: "Distribuidora Boa Safra",
  amount: 1234.5,
  dueDate: "2026-12-10",
  method: "pix",
  description: "Verduras da semana",
  pixKey: "boasafra@exemplo.com",
  boletoCode: "",
  hasPhoto: true,
  status: "pending",
  paidAmount: 0,
  paidAt: null,
  ...extra,
});

describe("fornecedor como tipo de pessoa", () => {
  it("normaliza o tipo e a forma de pagamento preferida", () => {
    const supplier = normalizePerson({ name: "Boa Safra", kind: "supplier", preferredMethod: "boleto" });
    expect(supplier).toMatchObject({ kind: "supplier", preferredMethod: "boleto" });
    expect(normalizePerson({ name: "Ana", preferredMethod: "cheque" }).preferredMethod).toBe("pix");
  });

  it("pagamento de fornecedor vai para a categoria Fornecedores e conta como da equipe", () => {
    const supplier = normalizePerson({ id: "s1", name: "Boa Safra", kind: "supplier" });
    const bill = teamPaymentBill(supplier, { amount: 100, dueDate: "2026-12-10", description: "x" });
    expect(bill).toMatchObject({ category: "Fornecedores", subcategory: "Mercadorias", payeeId: "s1" });
    expect(isTeamBill({ category: "Fornecedores" })).toBe(true);
  });

  it("estado antigo ganha a categoria Fornecedores", () => {
    expect(hydrate({ categories: { Moradia: [] } }).categories.Fornecedores).toEqual(["Mercadorias", "Serviços"]);
    expect(createInitialState({ seeded: false }).categories.Fornecedores).toBeDefined();
  });

  it("normalizeBill preserva o vínculo com o lançamento externo", () => {
    const meta = { submittedBy: "Marcos", createdAt: "2026-12-06T16:30:00.000Z", method: "pix", pixKey: "x", boletoCode: "", hasPhoto: true };
    expect(normalizeBill({ totalAmount: 1, externalId: "ext-1", externalMeta: meta })).toMatchObject({ externalId: "ext-1", externalMeta: meta });
    expect(normalizeBill({ totalAmount: 1 })).toMatchObject({ externalId: null, externalMeta: null });
  });
});

describe("entryToBill", () => {
  it("fornecedor novo vira cadastro e pagamento em aberto", () => {
    const { bill, newPerson } = entryToBill(entry(), []);
    expect(newPerson).toMatchObject({ name: "Distribuidora Boa Safra", kind: "supplier", pixKey: "boasafra@exemplo.com", pixKeyType: "email" });
    expect(newPerson.notes).toContain("lançamento");
    expect(bill).toMatchObject({
      creditor: "Distribuidora Boa Safra",
      category: "Fornecedores",
      totalAmount: 1234.5,
      paidAmount: 0,
      dueDate: "2026-12-10",
      payeeId: newPerson.id,
      paymentMethod: "pix",
      externalId: "ext-1",
      notes: "Verduras da semana",
    });
    expect(bill.externalMeta).toMatchObject({ submittedBy: "Marcos", hasPhoto: true, pixKey: "boasafra@exemplo.com" });
  });

  it("fornecedor já cadastrado com o mesmo nome (sem acento/maiúscula) é reaproveitado", () => {
    const existing = normalizePerson({ id: "s1", name: "Distribuídora boa safra", kind: "supplier" });
    const { bill, newPerson } = entryToBill(entry(), [existing]);
    expect(newPerson).toBeNull();
    expect(bill.payeeId).toBe("s1");
  });

  it("funcionário da lista usa o cadastro e a categoria Equipe", () => {
    const ana = normalizePerson({ id: "p1", name: "Ana", kind: "employee" });
    const { bill, newPerson } = entryToBill(entry({ kind: "employee", payeeId: "p1", payeeName: "Ana", method: "dinheiro", pixKey: "" }), [ana]);
    expect(newPerson).toBeNull();
    expect(bill).toMatchObject({ category: "Equipe", subcategory: "Funcionários", payeeId: "p1", paymentMethod: "dinheiro" });
  });

  it("boleto guarda a linha digitável no histórico do pagamento", () => {
    const { bill } = entryToBill(entry({ method: "boleto", pixKey: "", boletoCode: "23790.12345 60000.123456" }), []);
    expect(bill.externalMeta.boletoCode).toBe("23790.12345 60000.123456");
    expect(bill.paymentMethod).toBe("boleto");
  });
});

describe("mergeImported", () => {
  it("importa uma vez só, mesmo se a caixa devolver o mesmo lançamento de novo", () => {
    const state = createInitialState({ seeded: false });
    const first = mergeImported(state, [entry(), entry({ id: "ext-2", payeeName: "Açougue Central", amount: 300 })]);
    expect(first.importedIds).toEqual(["ext-1", "ext-2"]);
    expect(first.state.bills.filter((b) => b.externalId)).toHaveLength(2);
    expect(first.state.people.filter((p) => p.kind === "supplier")).toHaveLength(2);

    const again = mergeImported(first.state, [entry()]);
    expect(again.importedIds).toEqual(["ext-1"]); // confirma de novo no Worker
    expect(again.state).toBe(first.state); // nada mudou
  });

  it("dois lançamentos do mesmo fornecedor novo criam um cadastro só", () => {
    const state = createInitialState({ seeded: false });
    const { state: next } = mergeImported(state, [entry(), entry({ id: "ext-2", amount: 50 })]);
    expect(next.people).toHaveLength(1);
    expect(next.bills.every((b) => b.payeeId === next.people[0].id)).toBe(true);
  });

  it("lançamento de funcionário que não existe mais entra sem vínculo, sem quebrar", () => {
    const state = createInitialState({ seeded: false });
    const { state: next, importedIds } = mergeImported(state, [entry({ kind: "employee", payeeId: "sumiu", payeeName: "Fulano" })]);
    expect(importedIds).toEqual(["ext-1"]);
    expect(next.bills[0]).toMatchObject({ creditor: "Fulano", payeeId: null, category: "Equipe" });
  });
});

describe("billStatusUpdate", () => {
  const base = () => entryToBill(entry(), []).bill;

  it("pendente, parcial e pago com a data da última baixa", () => {
    expect(billStatusUpdate(base())).toEqual({ id: "ext-1", status: "pending", paidAmount: 0, paidAt: null });
    const partial = applyPayment(base(), 200, new Date(2026, 11, 6, 14, 5));
    expect(billStatusUpdate(partial)).toEqual({ id: "ext-1", status: "partial", paidAmount: 200, paidAt: "2026-12-06T14:05:00" });
    const paid = applyPayment(partial, 5000, new Date(2026, 11, 7, 9, 0));
    expect(billStatusUpdate(paid)).toMatchObject({ status: "paid", paidAmount: 1234.5, paidAt: "2026-12-07T09:00:00" });
  });

  it("pagamento sem lançamento externo não gera status", () => {
    expect(billStatusUpdate(normalizeBill({ totalAmount: 10 }))).toBeNull();
  });

  it("cancelado quando o pagamento é excluído", () => {
    expect(billStatusUpdate(base(), { cancelled: true })).toEqual({ id: "ext-1", status: "cancelled", paidAmount: 0, paidAt: null });
  });
});

describe("payeesForPublish", () => {
  it("só ativos, com tipo e forma preferida; chave Pix só de fornecedor", () => {
    const people = [
      normalizePerson({ id: "p1", name: "Ana", kind: "employee", pixKey: "000.000.000-00" }),
      normalizePerson({ id: "s1", name: "Boa Safra", kind: "supplier", pixKey: "boasafra@exemplo.com", preferredMethod: "boleto" }),
      normalizePerson({ id: "p2", name: "Inativo", active: false }),
    ];
    expect(payeesForPublish(people)).toEqual([
      { id: "p1", name: "Ana", kind: "employee", preferredMethod: "pix" },
      { id: "s1", name: "Boa Safra", kind: "supplier", preferredMethod: "boleto", pixKey: "boasafra@exemplo.com" },
    ]);
  });
});

describe("statusChanges · o que vai para o formulário", () => {
  const up = (id, status, paidAmount = 0, paidAt = null) => ({ id, status, paidAmount, paidAt });
  const map = (...items) => new Map(items.map((u) => [u.id, u]));

  it("pagamento que sumiu do estado (sair da conta, reiniciar) NÃO vira cancelado", () => {
    expect(statusChanges(map(up("a", "pending"), up("b", "paid", 10, "x")), map())).toEqual([]);
  });

  it("recém-importado e pendente não é reenviado; mudança de status é", () => {
    const changes = statusChanges(map(up("a", "pending")), map(up("a", "paid", 10, "2026-12-06T10:00:00"), up("b", "pending")));
    expect(changes).toEqual([up("a", "paid", 10, "2026-12-06T10:00:00")]);
  });

  it("baixa desfeita volta a pendente", () => {
    expect(statusChanges(map(up("a", "paid", 10, "x")), map(up("a", "pending")))).toEqual([up("a", "pending")]);
  });
});
