import { describe, expect, it } from "vitest";
import { barcodeLooksValid, cleanBarcode, dueTone, formatBarcode } from "../due.js";

const NOW = new Date(2026, 11, 6, 15, 0);
const bill = (dueDate, over = {}) => ({ dueDate, totalAmount: 100, paidAmount: 0, ...over });

describe("dueTone", () => {
  it("vencido, hoje, em até 3 dias e longe", () => {
    expect(dueTone(bill("2026-12-01"), NOW)).toBe("overdue");
    expect(dueTone(bill("2026-12-06"), NOW)).toBe("today");
    expect(dueTone(bill("2026-12-09"), NOW)).toBe("soon");
    expect(dueTone(bill("2026-12-10"), NOW)).toBeNull();
  });
  it("quitado nunca fica vermelho", () => {
    expect(dueTone(bill("2026-12-01", { paidAmount: 100 }), NOW)).toBeNull();
  });
});

describe("código de barras", () => {
  it("guarda só os números e reconhece os tamanhos de boleto", () => {
    const typed = "23793.38128 60000.000003 00000.000400 1 84340000012345";
    expect(cleanBarcode(typed)).toBe("23793381286000000000300000000400184340000012345");
    expect(barcodeLooksValid(cleanBarcode(typed))).toBe(true);
    expect(barcodeLooksValid("123")).toBe(false);
  });
  it("formata a linha digitável de 47 dígitos para leitura", () => {
    expect(formatBarcode("23793381286000000000300000000400184340000012345")).toBe(
      "23793.38128 60000.000003 00000.000400 1 84340000012345",
    );
  });
});
