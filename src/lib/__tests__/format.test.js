import { describe, expect, it } from "vitest";
import {
  addMonthsToKey,
  daysUntil,
  dueLabel,
  monthKeyOf,
  monthLabel,
  parseDay,
  toISODay,
} from "../format.js";

describe("datas de calendário", () => {
  it("não desloca o dia ao ler YYYY-MM-DD (armadilha do UTC-3)", () => {
    expect(parseDay("2026-11-20").getDate()).toBe(20);
    expect(parseDay("2026-01-01").getMonth()).toBe(0);
    expect(toISODay(parseDay("2026-11-20"))).toBe("2026-11-20");
  });

  it("conta dias inteiros entre datas", () => {
    const from = new Date(2026, 10, 20, 23, 30); // 20/11 23:30 local
    expect(daysUntil("2026-11-20", from)).toBe(0);
    expect(daysUntil("2026-11-25", from)).toBe(5);
    expect(daysUntil("2026-11-18", from)).toBe(-2);
  });

  it("rotula vencimento em linguagem natural", () => {
    const from = new Date(2026, 10, 20, 9);
    expect(dueLabel("2026-11-20", from)).toBe("vence hoje");
    expect(dueLabel("2026-11-21", from)).toBe("vence amanhã");
    expect(dueLabel("2026-11-27", from)).toBe("vence em 7 dias");
    expect(dueLabel("2026-11-19", from)).toBe("venceu ontem");
  });
});

describe("chave de mês", () => {
  it("extrai e formata o mês", () => {
    expect(monthKeyOf("2026-11-20T10:15:00")).toBe("2026-11");
    expect(monthLabel("2026-11")).toBe("novembro de 2026");
  });

  it("anda para frente e para trás virando o ano", () => {
    expect(addMonthsToKey("2026-12", 1)).toBe("2027-01");
    expect(addMonthsToKey("2026-01", -1)).toBe("2025-12");
  });
});
