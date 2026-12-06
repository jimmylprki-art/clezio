/**
 * Regressões da auditoria de 2026-12: cada bloco cobre um bug encontrado no
 * app publicado ou na leitura do código.
 */
import { describe, expect, it } from "vitest";
import { parseMoney, toNumber } from "../format.js";
import { carriedOverBills, daysUntilClosing, daysUntilDue, monthSnapshot, recommendCard, spendingByCategory } from "../finance.js";
import { dedupeStatement, parseCSV, parseOFX } from "../importStatement.js";
import { localAnswer, parseAmount, parseEntry } from "../localAdvisor.js";
import { normalizeCard, normalizeExpense } from "../../state/initialState.js";

const plain = (text) => String(text).replace(/\u00a0/g, " ");

describe("parseMoney · valores digitados", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,56", 1234.56],
    ["42,90", 42.9],
    ["42.90", 42.9],
    ["1,234.56", 1234.56],
    ["12.000", 12000],
    ["5.200,00", 5200],
    ["1.234.567", 1234567],
    ["R$ 350", 350],
    ["R$ 1.234", 1234],
    ["-10,5", -10.5],
    ["(123,45)", -123.45],
    ["0.125", 0.125],
  ])("%s → %s", (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it("devolve null sem número", () => {
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney(undefined)).toBeNull();
  });

  it("toNumber usa a mesma leitura: limite '12.000' não vira R$ 12", () => {
    expect(toNumber("12.000")).toBe(12000);
    expect(toNumber("1.234,56")).toBe(1234.56);
    expect(toNumber(42.9)).toBe(42.9);
    expect(toNumber("")).toBe(0);
  });
});

describe("boletos vencidos de meses anteriores", () => {
  const now = new Date(2026, 11, 5, 12); // 05/12/2026
  const state = {
    bills: [
      { id: "nov-luz", creditor: "Celesc", category: "Moradia", totalAmount: 285.5, paidAmount: 0, dueDate: "2026-11-18" },
      { id: "nov-fatura", creditor: "Fatura", category: "Cartão de Crédito", totalAmount: 7000, paidAmount: 0, dueDate: "2026-11-20" },
      { id: "nov-pago", creditor: "Água", category: "Moradia", totalAmount: 90, paidAmount: 90, dueDate: "2026-11-10" },
      { id: "dez-net", creditor: "Internet", category: "Moradia", totalAmount: 120, paidAmount: 0, dueDate: "2026-12-15" },
    ],
    expenses: [],
  };

  it("entram no 'falta pagar' do mês atual", () => {
    const snap = monthSnapshot(state, "2026-12", now);
    expect(snap.billsRemaining).toBe(7405.5);
    expect(snap.overdueCount).toBe(2);
    expect(snap.openCount).toBe(3);
    expect(snap.carriedOverRemaining).toBe(7285.5);
    expect(snap.bills.map((b) => b.id)).toEqual(["nov-luz", "nov-fatura", "dez-net"]);
  });

  it("boleto quitado não é carregado", () => {
    expect(carriedOverBills(state.bills, "2026-12", now).map((b) => b.id)).not.toContain("nov-pago");
  });

  it("mês passado mostra só o próprio histórico", () => {
    const snap = monthSnapshot(state, "2026-10", now);
    expect(snap.bills).toHaveLength(0);
  });

  it("pagamento parcial de boleto antigo não conta como gasto do mês atual", () => {
    const partial = { ...state, bills: [{ ...state.bills[0], paidAmount: 100 }] };
    const snap = monthSnapshot(partial, "2026-12", now);
    expect(spendingByCategory(snap)).toHaveLength(0);
    expect(snap.billsRemaining).toBe(185.5);
  });

  it("o Secretário local deixa de dizer que está tudo quitado", () => {
    const snap = monthSnapshot(state, "2026-12", now);
    const answer = plain(
      localAnswer({
        promptId: "where-money-goes",
        snapshot: snap,
        buckets: { income: 0, essentials: 0, wants: 0, debt: 0, savings: 0 },
        state: { cards: [] },
      }),
    );
    expect(answer).not.toContain("quitados");
    expect(answer).toContain("R$ 7.405,50");
  });
});

describe("prazos de cartão com dia 29–31", () => {
  it("dia 31 em novembro é o último dia do mês", () => {
    expect(daysUntilClosing({ closingDay: 31 }, new Date(2026, 10, 20, 9))).toBe(10);
  });

  it("depois do fechamento conta até o mês seguinte, sem transbordar fevereiro", () => {
    // 31/01 → 30 de fevereiro não existe: fecha em 28/02/2027
    expect(daysUntilDue({ dueDay: 30 }, new Date(2027, 0, 31, 9))).toBe(28);
  });

  it("mesmo dia é zero", () => {
    expect(daysUntilClosing({ closingDay: 5 }, new Date(2026, 11, 5, 23))).toBe(0);
  });
});

describe("recomendação sem limite mostra moeda formatada", () => {
  it("usa R$ em vez de toFixed", () => {
    const result = recommendCard([{ id: "a", name: "Nubank", limit: 1000, used: 900, closingDay: 1 }], 5000);
    expect(plain(result.reason)).toContain("R$ 100,00");
  });
});

describe("importação de extrato", () => {
  it("CSV com ponto decimal (Nubank conta) não multiplica por 100", () => {
    const items = parseCSV("Data,Valor,Identificador,Descrição\n04/12/2026,-42.90,abc,Mercado");
    expect(items[0]).toMatchObject({ amount: 42.9, type: "debit", description: "Mercado" });
  });

  it("fatura Nubank (date,title,amount): compra positiva é débito", () => {
    const items = parseCSV("date,title,amount\n2026-12-04,Uber,18.50\n2026-12-05,Pagamento recebido,-500.00");
    expect(items[0]).toMatchObject({ description: "Uber", amount: 18.5, type: "debit" });
    expect(items[1].type).toBe("credit");
  });

  it("'Data Lançamento' é a data, e a descrição vem da coluna certa (Inter)", () => {
    const items = parseCSV("Data Lançamento;Histórico;Descrição;Valor;Saldo\n04/12/2026;Compra no débito;Padaria Pão;-1.234,56;10,00");
    expect(items[0]).toMatchObject({ date: "2026-12-04", description: "Padaria Pão", amount: 1234.56, type: "debit" });
  });

  it("colunas débito/crédito com ponto decimal", () => {
    const items = parseCSV("date,description,debit,credit\n2026-11-15,Mercado,42.90,");
    expect(items[0].amount).toBe(42.9);
  });

  it("OFX com vírgula decimal", () => {
    const items = parseOFX("<STMTTRN><DTPOSTED>20261204<TRNAMT>-1.234,56<MEMO>Loja</STMTTRN>");
    expect(items[0]).toMatchObject({ amount: 1234.56, type: "debit" });
  });

  it("reimportar o mesmo arquivo não duplica lançamentos", () => {
    const expenses = [{ date: "2026-12-04T12:00:00", amount: 42.9, description: "Mercado" }];
    const items = [
      { date: "2026-12-04", amount: 42.9, description: "Mercado", type: "debit" },
      { date: "2026-12-04", amount: 42.9, description: "Mercado", type: "debit" },
      { date: "2026-12-05", amount: 10, description: "Café", type: "debit" },
    ];
    const { fresh, duplicates } = dedupeStatement(items, expenses);
    expect(duplicates).toHaveLength(1);
    expect(fresh.map((i) => i.description)).toEqual(["Mercado", "Café"]);
  });
});

describe("Secretário local · frases", () => {
  const today = new Date(2026, 10, 20, 12);

  it.each([
    ["conta de luz vence dia 10 valor 230,00", 230],
    ["boleto 10/12 de 230,00", 230],
    ["gastei 5 reais no pão", 5],
    ["comprei 2 tênis de 300", 300],
    ["posso comprar 350.50?", 350.5],
    ["paguei 1.500 no aluguel", 1500],
  ])("valor de %s é %s", (text, expected) => {
    expect(parseAmount(text)).toBe(expected);
  });

  it("'dia 31' em novembro vence em 30/11", () => {
    expect(parseEntry("conta de luz dia 31 valor 120,00", { today }).dueDate).toBe("2026-11-30");
  });

  it("data impossível não vira vencimento", () => {
    expect(parseEntry("boleto internet 42/90 99,90", { today }).dueDate).toBeUndefined();
  });

  it("'ontem' é relativo ao dia informado", () => {
    expect(parseEntry("gastei 30 no ifood ontem", { today }).date).toBe("2026-11-19T12:00:00");
  });

  it("'posso comprar' lê centavos com ponto", () => {
    const snap = { expensesTotal: 0, billsRemaining: 0, bills: [], expenses: [], openBills: [] };
    const answer = plain(localAnswer({ promptId: "can-i-buy", message: "posso comprar 350.50?", snapshot: snap, buckets: { income: 1000 }, state: { cards: [] } }));
    expect(answer).toContain("R$ 649,50");
  });
});

describe("normalização do estado", () => {
  it("data sem hora não volta um dia no fuso do Brasil", () => {
    expect(normalizeExpense({ amount: 1, date: "2026-12-04" }).date.slice(0, 10)).toBe("2026-12-04");
  });

  it("dia de fechamento fora de 1–31 cai no padrão", () => {
    expect(normalizeCard({ closingDay: 40, dueDay: 0 })).toMatchObject({ closingDay: 1, dueDay: 10 });
    expect(normalizeCard({ closingDay: "28", dueDay: "5" })).toMatchObject({ closingDay: 28, dueDay: 5 });
  });
});

describe("'Já pago' conta só o que foi pago no mês", () => {
  const now = new Date(2026, 11, 6, 12);
  const state = {
    expenses: [],
    bills: [
      // fatura de novembro, paga em parte em novembro e em parte em dezembro
      {
        id: "fatura",
        creditor: "Fatura",
        totalAmount: 10000,
        paidAmount: 4000,
        dueDate: "2026-11-20",
        payments: [
          { date: "2026-11-21T09:00:00", amount: 3000 },
          { date: "2026-12-02T09:00:00", amount: 1000 },
        ],
      },
      // boleto de dezembro pago antes do histórico existir (sem data)
      { id: "luz", creditor: "Luz", totalAmount: 200, paidAmount: 200, dueDate: "2026-12-03" },
      // boleto de novembro pago antes do histórico: pertence a novembro
      { id: "agua", creditor: "Água", totalAmount: 90, paidAmount: 90, dueDate: "2026-11-10" },
    ],
  };

  it("dezembro soma o Pix de dezembro e o boleto antigo de dezembro", () => {
    expect(monthSnapshot(state, "2026-12", now).paidInMonth).toBe(1200);
  });

  it("novembro soma o que foi pago em novembro", () => {
    expect(monthSnapshot(state, "2026-11", now).paidInMonth).toBe(3090);
  });

  it("o Secretário usa o pago no mês", () => {
    const snap = monthSnapshot(state, "2026-12", now);
    const answer = plain(localAnswer({ promptId: "where-money-goes", snapshot: snap, buckets: { income: 0 }, state: { cards: [] } }));
    expect(answer).toContain("R$ 1.200,00 em boletos pagos");
  });
});
