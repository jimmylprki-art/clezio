import { describe, expect, it } from "vitest";
import { maskMoney, moneyText } from "../moneyMask.js";
import { parseMoney } from "../format.js";

describe("maskMoney", () => {
  it("os dois últimos números são centavos", () => {
    expect(maskMoney("291748")).toBe("2.917,48");
    expect(maskMoney("5")).toBe("0,05");
    expect(maskMoney("25000")).toBe("250,00");
    expect(maskMoney("")).toBe("");
  });
  it("continua certo enquanto a pessoa digita e apaga sobre o texto já formatado", () => {
    expect(maskMoney("2.917,489")).toBe("29.174,89");
    expect(maskMoney("2.917,4")).toBe("291,74");
    expect(maskMoney("R$ 1.234,56")).toBe("1.234,56");
  });
  it("o texto do campo volta como número certo", () => {
    expect(parseMoney(maskMoney("291748"))).toBe(2917.48);
    expect(parseMoney(moneyText(250))).toBe(250);
    expect(moneyText(1234.5)).toBe("1.234,50");
    expect(moneyText(0)).toBe("");
  });
});
