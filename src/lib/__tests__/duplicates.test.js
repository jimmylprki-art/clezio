import { describe, expect, it } from "vitest";
import { barcodeKey, duplicateMessage, findDuplicateBill, findDuplicateExpense } from "../duplicates.js";
import { checkReceipt } from "../receiptCheck.js";

// Código de barras de 44 números e a linha digitável de 47 que o representa.
const BARCODE = "23793381286000123456789012345678901234567890".slice(0, 44);
const LINHA =
  BARCODE.slice(0, 4) + BARCODE.slice(19, 24) + "1" +
  BARCODE.slice(24, 34) + "2" +
  BARCODE.slice(34, 44) + "3" +
  BARCODE[4] + BARCODE.slice(5, 19);

const bills = [
  { id: "a", creditor: "Enel Energia", totalAmount: 245.9, dueDate: "2026-12-10", barcode: LINHA },
  { id: "b", creditor: "Condomínio", totalAmount: 800, dueDate: "2026-12-05", barcode: "" },
];

describe("barcodeKey", () => {
  it("linha digitável e código de barras do mesmo boleto dão a mesma chave", () => {
    expect(LINHA).toHaveLength(47);
    expect(barcodeKey(LINHA)).toBe(BARCODE);
    expect(barcodeKey(BARCODE)).toBe(BARCODE);
  });
  it("arrecadação de 48 tira os 4 dígitos verificadores", () => {
    const l48 = "83660000001" + "5" + "23456789012" + "6" + "34567890123" + "7" + "45678901234" + "8";
    expect(barcodeKey(l48)).toBe("83660000001" + "23456789012" + "34567890123" + "45678901234");
  });
});

describe("findDuplicateBill", () => {
  it("barra o mesmo código mesmo digitado com pontos ou como código de 44", () => {
    expect(findDuplicateBill(bills, { creditor: "Outro", totalAmount: 1, dueDate: "2027-01-01", barcode: BARCODE })?.bill.id).toBe("a");
    const formatted = LINHA.replace(/(\d{5})/g, "$1.");
    expect(findDuplicateBill(bills, { creditor: "X", totalAmount: 1, dueDate: "2027-01-01", barcode: formatted })?.reason).toBe("barcode");
  });
  it("barra mesmo credor + valor + vencimento, sem ligar para acento e maiúscula", () => {
    const dup = findDuplicateBill(bills, { creditor: "condominio ", totalAmount: "800,00", dueDate: "2026-12-05" });
    expect(dup?.bill.id).toBe("b");
    expect(duplicateMessage(dup)).toContain("05/12/2026");
  });
  it("deixa passar quando muda valor ou vencimento", () => {
    expect(findDuplicateBill(bills, { creditor: "Condomínio", totalAmount: 800, dueDate: "2027-01-05" })).toBeNull();
    expect(findDuplicateBill(bills, { creditor: "Condomínio", totalAmount: 810, dueDate: "2026-12-05" })).toBeNull();
  });
});

describe("checkReceipt", () => {
  it("bate, juros na quitação, não bate e ilegível", () => {
    expect(checkReceipt({ read: "R$ 245,90", typed: 245.9, remaining: 245.9 }).status).toBe("match");
    expect(checkReceipt({ read: 250.1, typed: 245.9, remaining: 245.9 })).toMatchObject({ status: "interest", extra: 4.2 });
    expect(checkReceipt({ read: 100, typed: 245.9, remaining: 245.9 })).toMatchObject({ status: "mismatch", amount: 100 });
    expect(checkReceipt({ read: 300, typed: 100, remaining: 245.9 }).status).toBe("mismatch");
    expect(checkReceipt({ read: null, typed: 100, remaining: 245.9 }).status).toBe("unknown");
  });
});

describe("duplicidade pelo OCR (leituras diferentes do mesmo boleto)", () => {
  const enel = [{ id: "e", creditor: "ENEL DISTRIBUIÇÃO SÃO PAULO S/A", totalAmount: 245.9, dueDate: "2026-12-10", barcode: "" }];
  it("mesmo credor escrito diferente + valor + vencimento", () => {
    expect(findDuplicateBill(enel, { creditor: "Enel", totalAmount: 245.9, dueDate: "2026-12-10" })?.bill.id).toBe("e");
    expect(findDuplicateBill(enel, { creditor: "Enel Sao Paulo", totalAmount: "245,90", dueDate: "2026-12-10" })?.bill.id).toBe("e");
    expect(findDuplicateBill(enel, { creditor: "Sabesp", totalAmount: 245.9, dueDate: "2026-12-10" })).toBeNull();
  });
  it("código lido com 1 número errado ainda é o mesmo boleto", () => {
    const wrong = BARCODE.slice(0, 30) + (BARCODE[30] === "9" ? "8" : "9") + BARCODE.slice(31);
    expect(findDuplicateBill(bills, { creditor: "?", totalAmount: 1, dueDate: "2030-01-01", barcode: wrong })?.reason).toBe("barcode");
  });
  it("dois boletos com códigos bem diferentes não são duplicados, mesmo com valor e data iguais", () => {
    // Os dois passam no dígito verificador; código inválido foi lido errado e não vale como prova.
    const other = "836400000011331201380002812884627116080136181551";
    const list = [{ id: "x", creditor: "Escola", totalAmount: 500, dueDate: "2026-12-10", barcode: "00190500954014481606906809350314337370000000100" }];
    expect(findDuplicateBill(list, { creditor: "Escola", totalAmount: 500, dueDate: "2026-12-10", barcode: other })).toBeNull();
  });
  it("gasto pela foto: mesmo valor, dia e descrição", () => {
    const expenses = [{ description: "Supermercado Angeloni", amount: 87.3, date: "2026-12-06T10:00:00" }];
    expect(findDuplicateExpense(expenses, { description: "ANGELONI", amount: "87,30", date: "2026-12-06" })).toBeTruthy();
    expect(findDuplicateExpense(expenses, { description: "Angeloni", amount: 87.3, date: "2026-12-07" })).toBeNull();
  });
});
