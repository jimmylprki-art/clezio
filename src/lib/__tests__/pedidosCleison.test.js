import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { barcodeIsValid } from "../barcodeCheck.js";
import { summarizeForAI } from "../context.js";
import { findDuplicateBill } from "../duplicates.js";
import { applyCardPayment, budgetBuckets, monthSnapshot } from "../finance.js";
import { checkReceipt, photoKey, receiptUsedBy } from "../receiptCheck.js";
import { createInitialState, normalizeBill, normalizeCard } from "../../state/initialState.js";

// Exemplos públicos de linha digitável (Banco do Brasil e conta de consumo).
const VALID_47 = "00190500954014481606906809350314337370000000100";
const VALID_48 = "836400000011331201380002812884627116080136181551";

describe("dígito verificador", () => {
  it("aceita códigos certos e recusa um número trocado ou faltando", () => {
    expect(barcodeIsValid(VALID_47)).toBe(true);
    expect(barcodeIsValid(VALID_48)).toBe(true);
    expect(barcodeIsValid(`${VALID_47.slice(0, 12)}9${VALID_47.slice(13)}`)).toBe(false);
    expect(barcodeIsValid(VALID_47.slice(0, 45))).toBe(false);
    expect(barcodeIsValid("")).toBe(false);
  });
});

describe("boleto em dobro com o código lido errado (Vale Verde, 08/12)", () => {
  const first = { id: "v1", creditor: "VALE VERDE DISTRIBUIDORA DE CARNES LTDA", totalAmount: 801.58, dueDate: "2026-12-07", category: "Alimentação", barcode: "74891126288170410903211278401085916530000060158" };
  const again = { creditor: "Vale Verde Distribuidora de Carnes", totalAmount: 801.58, dueDate: "2026-12-07", category: "Fornecedores", barcode: "748911262881741090321127840108591653000008015" };
  it("barra mesmo com outra categoria", () => {
    expect(findDuplicateBill([first], again)?.bill.id).toBe("v1");
  });
  it("não barra outro valor do mesmo fornecedor", () => {
    expect(findDuplicateBill([first], { ...again, totalAmount: 802.1 })).toBeNull();
  });
});

describe("comprovante", () => {
  const base = { typed: 100, remaining: 100, answered: true, creditor: "Celesc Distribuição" };
  it("foto que não é comprovante trava a baixa", () => {
    expect(checkReceipt({ ...base, read: null }).status).toBe("not_receipt");
    expect(checkReceipt({ ...base, read: 100, isReceipt: false }).status).toBe("not_receipt");
  });
  it("comprovante bem maior não passa como juros", () => {
    expect(checkReceipt({ ...base, read: 5000, isReceipt: true }).status).toBe("interest_high");
    expect(checkReceipt({ ...base, typed: 5000, read: 5000, isReceipt: true }).status).toBe("interest_high");
    expect(checkReceipt({ ...base, read: 108, isReceipt: true })).toMatchObject({ status: "interest", extra: 8 });
  });
  it("mesmo valor para outra pessoa pede confirmação", () => {
    expect(checkReceipt({ ...base, read: 100, isReceipt: true, payee: "Padaria do João" }).status).toBe("other_payee");
    expect(checkReceipt({ ...base, read: 100, isReceipt: true, payee: "CELESC DISTRIBUICAO S.A." }).status).toBe("match");
  });
  it("a mesma foto não dá baixa em duas contas", () => {
    const key = photoKey("data:image/jpeg;base64,AAAA");
    const bills = [{ id: "a", payments: [{ amount: 1, receiptKey: key }] }];
    expect(receiptUsedBy(bills, key)?.id).toBe("a");
    expect(receiptUsedBy(bills, photoKey("data:image/jpeg;base64,AAAB"))).toBeNull();
  });
});

describe("cartão", () => {
  it("pagar a fatura devolve o limite e o histórico sobrevive ao salvar", () => {
    const card = normalizeCard({ id: "c", name: "Nubank", limit: 1000, used: 600 });
    const paid = normalizeCard(applyCardPayment(card, 250, new Date(2026, 11, 9), { receiptId: "r1" }));
    expect(paid.used).toBe(350);
    expect(paid.payments).toMatchObject([{ amount: 250, receiptId: "r1" }]);
    expect(applyCardPayment(paid, 9999).used).toBe(0);
  });
});

describe("IA enxerga boletos de outros meses", () => {
  it("manda o boleto da Celesc de 11/05/2027", () => {
    const state = { ...createInitialState({ seeded: false }), bills: [normalizeBill({ id: "x", creditor: "Celesc", totalAmount: 90, dueDate: "2027-05-11" })] };
    const snap = monthSnapshot(state, "2026-12", new Date(2026, 11, 8));
    const out = summarizeForAI(state, snap, budgetBuckets(snap, 0));
    expect(out.boletos).toEqual([]);
    expect(out.boletosDeOutrosMeses).toMatchObject([{ credor: "Celesc", vencimento: "2027-05-11", saldo: 90 }]);
  });
});

describe("IA: cache e espera do limite", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubEnv("VITE_AI_PROXY_URL", "https://proxy.test");
    const store = new Map();
    vi.stubGlobal("localStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const reply = (status, body) => ({ ok: status === 200, status, json: async () => body, headers: { get: () => null } });

  it("contexto que muda só no fim não reaproveita a resposta antiga", async () => {
    const { getCachedAnswer, setCachedAnswer } = await import("../ai.js");
    const long = "x".repeat(800);
    setCachedAnswer("tem boleto?", `${long}A`, { text: "não" }, null);
    expect(getCachedAnswer("tem boleto?", `${long}A`)?.text).toBe("não");
    expect(getCachedAnswer("tem boleto?", `${long}B`)).toBeNull();
  });

  it("espera 1 minuto e lê o comprovante na segunda tentativa", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(502, { error: "rate_limited", attempts: [{ result: "http_429:rate:TPM" }] })).mockResolvedValueOnce(reply(200, { isReceipt: true, amount: 10 }));
    vi.stubGlobal("fetch", fetchMock);
    const { readReceipt } = await import("../ai.js");
    const waits = [];
    const result = readReceipt("data:image/jpeg;base64,AAAA", { onWait: (s) => waits.push(s) });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await result).toMatchObject({ amount: 10 });
    expect(waits).toEqual([60, 0]);
  });

  it("cota do dia estourada não fica esperando", async () => {
    const fetchMock = vi.fn(async () => reply(502, { error: "rate_limited", attempts: [{ result: "http_429:rate:TPD" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const { extractFromImage } = await import("../ai.js");
    vi.stubGlobal("FileReader", class { readAsDataURL() { this.result = "data:image/png;base64,AAAA"; this.onload(); } });
    await expect(extractFromImage({ type: "image/png" }, { onWait: () => {} })).rejects.toThrow(/limite de hoje/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
