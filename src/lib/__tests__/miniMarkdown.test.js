import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "../miniMarkdown.js";

describe("parseInline", () => {
  it("separa negrito e itálico do texto", () => {
    expect(parseInline("**Risco:** 2 boletos *vencidos*")).toEqual([
      { type: "bold", text: "Risco:" },
      { type: "text", text: " 2 boletos " },
      { type: "italic", text: "vencidos" },
    ]);
  });

  it("asterisco solto e valores não viram formatação", () => {
    expect(parseInline("2 * 3 = R$ 6,00")).toEqual([{ type: "text", text: "2 * 3 = R$ 6,00" }]);
  });

  it("negrito sem fechamento fica como texto", () => {
    expect(parseInline("**sem fim")).toEqual([{ type: "text", text: "**sem fim" }]);
  });

  it("código inline vira texto destacado, sem interpretar o resto", () => {
    expect(parseInline("use `**x**` aqui")).toEqual([
      { type: "text", text: "use " },
      { type: "code", text: "**x**" },
      { type: "text", text: " aqui" },
    ]);
  });
});

describe("parseMarkdown", () => {
  it("monta parágrafos, listas e títulos", () => {
    const blocks = parseMarkdown("### Resumo\n**Risco:** alto\n\n- Celesc – R$ 285,50\n- Fatura – R$ 7.000,00\n\n1. Pague o vencido\n2. Corte gastos");
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "list"]);
    expect(blocks[2]).toMatchObject({ ordered: false });
    expect(blocks[2].items).toHaveLength(2);
    expect(blocks[3]).toMatchObject({ ordered: true, start: 1 });
    expect(blocks[3].items[1]).toEqual([{ type: "text", text: "Corte gastos" }]);
  });

  it("linhas seguidas do mesmo parágrafo mantêm a quebra", () => {
    const [block] = parseMarkdown("linha 1\nlinha 2");
    expect(block.type).toBe("paragraph");
    expect(block.lines).toHaveLength(2);
  });

  it("aceita • e * como marcador de lista", () => {
    const [block] = parseMarkdown("• um\n* dois");
    expect(block).toMatchObject({ type: "list", ordered: false });
    expect(block.items).toHaveLength(2);
  });

  it("texto vazio não gera blocos", () => {
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown(null)).toEqual([]);
  });
});
