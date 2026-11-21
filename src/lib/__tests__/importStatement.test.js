import { describe, expect, it } from "vitest";
import { parseCSV, parseOFX, parseStatement, statementSummary } from "../importStatement.js";

describe("parseOFX", () => {
  it("extrai débitos e créditos de um OFX", () => {
    const text = `
<OFX>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261115
<TRNAMT>-42.90
<MEMO>Mercado X
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261110120000
<TRNAMT>5000.00
<NAME>Salario
</STMTTRN>
</OFX>`;
    const items = parseOFX(text);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ date: "2026-11-15", description: "Mercado X", amount: 42.9, type: "debit" });
    expect(items[1]).toMatchObject({ date: "2026-11-10", type: "credit", amount: 5000 });
  });

  it("ignora blocos sem data ou valor", () => {
    const text = `<STMTTRN><TRNAMT>-10</STMTTRN>`;
    expect(parseOFX(text)).toHaveLength(0);
  });
});

describe("parseCSV", () => {
  it("detecta delimitador e colunas", () => {
    const text = "Data;Descrição;Valor\n15/11/2026;Mercado;42,90\n10/11/2026;Salario;5000,00";
    const items = parseCSV(text);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ date: "2026-11-15", description: "Mercado", amount: 42.9 });
  });

  it("aceita CSV com vírgula e colunas débito/crédito", () => {
    const text = "date,description,debit,credit\n2026-11-15,Mercado,42.90,\n2026-11-10,Salario,,5000.00";
    const items = parseCSV(text);
    expect(items).toHaveLength(2);
    expect(items[0].type).toBe("debit");
    expect(items[1].type).toBe("credit");
  });

  it("retorna vazio para arquivo sem header válido", () => {
    expect(parseCSV("foo;bar\n1;2")).toHaveLength(0);
  });
});

describe("parseStatement", () => {
  it("detecta OFX vs CSV automaticamente", () => {
    expect(parseStatement("<OFX><STMTTRN><DTPOSTED>20261115<TRNAMT>-10<MEMO>X</STMTTRN></OFX>")).toHaveLength(1);
    expect(parseStatement("Data;Descrição;Valor\n15/11/2026;X;10")).toHaveLength(1);
  });
});

describe("statementSummary", () => {
  it("resume débitos e créditos", () => {
    const items = [
      { date: "2026-11-15", description: "X", amount: 42.9, type: "debit" },
      { date: "2026-11-10", description: "Y", amount: 5000, type: "credit" },
    ];
    const s = statementSummary(items);
    expect(s.total).toBe(2);
    expect(s.debits).toBe(1);
    expect(s.credits).toBe(1);
    expect(s.debitAmount).toBe(42.9);
    expect(s.creditAmount).toBe(5000);
  });
});
