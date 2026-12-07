import { describe, expect, it } from "vitest";
import { barcodeKey, duplicateMessage, findDuplicateBill } from "../duplicates.js";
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
