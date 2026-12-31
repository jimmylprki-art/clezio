/**
 * Secretário local: o que o app ainda consegue fazer sem chave de IA.
 *
 * Dois papéis:
 *  1. transformar frase falada/digitada em lançamento ("gastei 42,90 no
 *     mercado no nubank ontem");
 *  2. responder às perguntas do painel com os números reais do usuário, sem
 *     inventar nada e sem chamar a rede.
 *
 * Tudo aqui é heurística declarada: quando não entende, devolve confiança baixa
 * e a interface pede confirmação em vez de lançar sozinha.
 */
import { CATEGORY_TREE, billRemaining, canIBuy, cardAvailable } from "./finance.js";
import { brl, daysUntil, dueLabel, monthLabel, parseDay, parseMoney, round2, toNumber } from "./format.js";
import { isTeamBill, teamTotals } from "./team.js";
import { parseSpokenDate, stripDates } from "./freeEntry.js";

const KEYWORDS = {
  Moradia: {
    Luz: ["luz", "energia", "celesc", "enel", "eletrica", "elétrica"],
    Água: ["agua", "água", "sanepar", "sabesp", "casan"],
    Internet: ["internet", "vivo", "claro", "tim", "oi fibra", "fibra", "net"],
    "Aluguel / Condomínio": ["aluguel", "condominio", "condomínio", "iptu"],
    Manutenção: ["manutencao", "manutenção", "reparo", "conserto"],
  },
  Alimentação: {
    Mercado: ["mercado", "supermercado", "supermercado", "hortifruti", "acougue", "açougue", "koch"],
    Padaria: ["padaria", "pao", "pão", "cafe da manha"],
    "Restaurante / Delivery": ["restaurante", "delivery", "ifood", "lanche", "pizza", "almoco", "almoço", "jantar", "burger"],
  },
  Transporte: {
    Combustível: ["gasolina", "combustivel", "combustível", "posto", "etanol", "diesel", "alcool"],
    "Uber / 99": ["uber", "99", "taxi", "táxi", "cabify"],
    Estacionamento: ["estacionamento", "zona azul"],
    Manutenção: ["pneu", "oficina", "revisao", "revisão", "mecanico", "mecânico"],
  },
  Saúde: {
    Farmácia: ["farmacia", "farmácia", "drogaria", "remedio", "remédio", "raia", "drogasil"],
    Consultas: ["consulta", "medico", "médico", "dentista", "psicologo"],
    Exames: ["exame", "laboratorio", "laboratório", "hemograma"],
  },
  Lazer: {
    "Streaming / Assinaturas": ["netflix", "spotify", "disney", "prime video", "assinatura", "streaming", "hbo", "youtube premium"],
    Passeios: ["cinema", "show", "passeio", "viagem", "bar", "cerveja"],
  },
  "Cartão de Crédito": {
    "Fatura Total": ["fatura", "cartao", "cartão"],
    "Pagamento Parcial / Rotativo": ["rotativo", "parcial", "juros do cartao"],
  },
  "Despesas Extras": {
    Serviços: ["servico", "serviço", "assinatura", "seguro", "curso"],
    Outros: [],
  },
};

const BILL_HINTS = ["boleto", "fatura", "conta", "vencimento", "vence", "pagar dia", "parcela"];
export const SUBSCRIPTIONS = ["netflix", "spotify", "disney", "hbo", "prime", "youtube premium", "icloud", "google one", "globoplay", "deezer", "assinatura"];

export function subscriptionExpenses(expenses) {
  return (expenses ?? []).filter((expense) =>
    SUBSCRIPTIONS.some((name) => normalize(expense.description).includes(name)),
  );
}

const normalize = (text) => ` ${String(text ?? "").toLowerCase().normalize("NFC")} `;

export function classify(text) {
  const haystack = normalize(text);
  let best = { category: "Despesas Extras", subcategory: "Outros", score: 0 };

  for (const [category, subcategories] of Object.entries(KEYWORDS)) {
    for (const [subcategory, words] of Object.entries(subcategories)) {
      for (const word of words) {
        if (!word) continue;
        if (haystack.includes(` ${word} `) || haystack.includes(`${word} `)) {
          const score = word.length;
          if (score > best.score) best = { category, subcategory, score };
        }
      }
    }
  }
  return { category: best.category, subcategory: best.subcategory };
}

const DATE_PATTERN = /\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g;
const DAY_PATTERN = /\bdia\s+\d{1,2}\b/gi;

/**
 * R$ 1.234,56 / 1.234,56 / 1234.56 / "50 reais" / "5 reais".
 *
 * Procura por prioridade, não pelo primeiro número da frase: em "vence dia 10,
 * valor 230,00" o valor é 230,00. Datas ("10/12") e "dia 15" nunca são valor.
 */
export function parseAmount(text) {
  // "31 de dezembro", "dia 15", "10/12" e "ontem" são data, nunca valor.
  const raw = stripDates(String(text ?? "")).replace(DATE_PATTERN, " ").replace(DAY_PATTERN, " ");
  const patterns = [
    /r\$\s*(\d[\d.,]*)/i,
    /(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)/,
    /(\d+[.,]\d{1,2})(?!\d)/,
    /(\d+)\s*(?:reais|real|conto)\b/i,
    /(\d{2,})/,
  ];
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (!match) continue;
    const value = parseMoney(match[1].replace(/[.,]$/, ""));
    if (value !== null && value > 0) return round2(value);
  }
  return null;
}

const pad2 = (n) => String(n).padStart(2, "0");
const isoOf = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** Dia N do mês, limitado ao último dia (dia 31 em novembro = 30/11). */
function dayOfMonth(year, monthIndex, day) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, last), 12);
}

function parseDueDate(text, today) {
  const raw = String(text ?? "");
  const full = raw.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);

  if (full) {
    const day = Number(full[1]);
    const month = Number(full[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let year = full[3] ? Number(full[3]) : today.getFullYear();
      if (year < 100) year += 2000;
      if (!full[3] && month < today.getMonth() + 1) year += 1;
      return isoOf(dayOfMonth(year, month - 1, day));
    }
  }

  const dayOnly = raw.match(/dia\s+(\d{1,2})/i);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    if (day >= 1 && day <= 31) {
      const offset = day < today.getDate() ? 1 : 0;
      return isoOf(dayOfMonth(today.getFullYear(), today.getMonth() + offset, day));
    }
  }

  if (/amanha|amanhã/i.test(raw)) {
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12);
    return isoOf(tomorrow);
  }

  return null;
}

function matchCard(text, cards) {
  const haystack = normalize(text);
  const contains = (term) => {
    const clean = normalize(term).trim();
    return clean.length >= 3 && haystack.includes(clean);
  };

  return (
    cards.find((card) => contains(card.name)) ??
    cards.find((card) => {
      // "Nubank Ultravioleta" é chamado de "nubank" no dia a dia.
      const firstToken = String(card.name).split(" ")[0];
      return contains(firstToken) && firstToken.length >= 4;
    }) ??
    cards.find((card) => contains(String(card.bank).split(" ")[0])) ??
    null
  );
}

const FILLER = /\b(gastei|paguei|comprei|recebi|custou|foi|deu|no|na|nos|nas|de|do|da|dos|das|em|por|pra|para|com|reais|real|ontem|anteontem|hoje|boleto|fatura|conta|cartao|cartão|credito|crédito|debito|débito|pix|dinheiro|dia|vence|vencimento|vencendo|pagar|valor)\b/gi;

/** Texto -> lançamento estruturado (usado quando não há IA configurada). */
export function parseEntry(text, { cards = [], today = new Date() } = {}) {
  const raw = String(text ?? "");
  const amount = parseAmount(raw);
  const { category, subcategory } = classify(raw);
  const card = matchCard(raw, cards);
  const wantsBill = BILL_HINTS.some((hint) => normalize(raw).includes(normalize(hint).trim()));
  // "gastei", "paguei", "comprei": a data dita é a do gasto (passado), nunca um vencimento.
  const spent = /\b(gastei|paguei|comprei|custou|gasto|compra|abasteci)\b/i.test(raw) && !wantsBill;
  const dueDate = spent ? null : parseDueDate(raw, today);

  let cleaned = stripDates(raw)
    .replace(/r\$\s*[\d.,]+/gi, " ")
    .replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\b/g, " ")
    .replace(/\b\d+[.,]\d{1,2}\b/g, " ")
    .replace(/\b\d{2}[/-]\d{2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(/\b\d+\b/g, " ");

  if (card) {
    for (const token of `${card.name} ${card.bank}`.split(/\s+/)) {
      if (token.length >= 4) cleaned = cleaned.replace(new RegExp(`\\b${token}\\b`, "gi"), " ");
    }
  }

  cleaned = cleaned.replace(FILLER, " ").replace(/\s+/g, " ").trim();

  // "ontem" / "anteontem" deslocam a data do lançamento, não o vencimento.
  let date;
  if (/\banteontem\b/i.test(raw)) date = shiftDay(today, -2);
  else if (/\bontem\b/i.test(raw)) date = shiftDay(today, -1);
  else if (spent || !dueDate) {
    // Sem data na frase = hoje. Com data ("dia 28", "28/12", "28 de dezembro"), vale a dita.
    const said = parseSpokenDate(raw, today, { past: true });
    if (said && said !== isoOf(today)) date = `${said}T12:00:00`;
  }

  return {
    kind: wantsBill || (dueDate && !card) ? "bill" : "expense",
    description: cleaned || category,
    creditor: wantsBill && cleaned ? cleaned : undefined,
    amount: amount ?? 0,
    dueDate: dueDate ?? undefined,
    date,
    category,
    subcategory,
    cardName: card?.name,
    confidence: amount ? (card || !wantsBill ? 0.6 : 0.45) : 0.15,
  };
}

function shiftDay(today, days) {
  const date = new Date(today);
  date.setDate(date.getDate() + days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

/* ------------------------------------------------------- respostas sem IA */

const bullets = (lines) => lines.filter(Boolean).map((line) => `• ${line}`).join("\n");

const TEAM_WHO = /equipe|funcion[aá]ri|freela|diarista|colaborador/i;
const TEAM_PAY = /pag|falta|pendente|dev[oe]|acert|sal[aá]rio|di[aá]ria|pix/i;
const isTeamQuestion = (text) => TEAM_WHO.test(text) && TEAM_PAY.test(text);

function teamAnswer(state, monthKey) {
  const people = state.people ?? [];
  const allBills = state.bills ?? [];
  if (!people.length && !allBills.some(isTeamBill)) {
    return "Ainda não há ninguém cadastrado na Equipe. Abra a aba Pix para cadastrar funcionários e freelancers com a chave Pix e registrar os pagamentos.";
  }
  const totals = teamTotals(people, allBills, monthKey);
  if (totals.pending <= 0) {
    return `Equipe em dia: nenhum Pix pendente. Pago neste mês: ${brl(totals.paidInMonth)}.`;
  }
  const open = allBills
    .filter((bill) => isTeamBill(bill) && billRemaining(bill) > 0)
    .sort((a, b) => parseDay(a.dueDate) - parseDay(b.dueDate));
  return [
    `Falta pagar ${brl(totals.pending)} para a equipe${totals.overdue ? ` — ${totals.overdue} pagamento(s) em atraso` : ""}.`,
    bullets(
      open
        .slice(0, 5)
        .map((bill) => `${bill.creditor}: ${brl(billRemaining(bill))}, ${dueLabel(bill.dueDate)}${bill.notes ? ` (${bill.notes})` : ""}`),
    ),
    open.length > 5 ? `…e mais ${open.length - 5}. Veja tudo na aba Pix.` : null,
    `Pago neste mês: ${brl(totals.paidInMonth)}.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function localAnswer({ promptId, message, snapshot, buckets, state }) {
  if (!promptId && isTeamQuestion(message ?? "")) return teamAnswer(state, snapshot.monthKey);
  const { bills, expenses, billsRemaining, expensesTotal, openBills, overdueCount } = snapshot;
  const topCategories = new Map();
  for (const expense of expenses) {
    topCategories.set(expense.category, (topCategories.get(expense.category) ?? 0) + toNumber(expense.amount));
  }
  const ranked = [...topCategories.entries()].sort((a, b) => b[1] - a[1]);
  const income = buckets.income;

  if (promptId === "where-money-goes" || /onde.*(dinheiro|gastando)|para onde/i.test(message ?? "")) {
    return [
      `Em ${monthLabel(snapshot.monthKey)} você já comprometeu ${brl(billsPaidOf(snapshot))} em boletos pagos e ${brl(expensesTotal)} em compras.`,
      ranked.length ? `Maiores saídas no cartão:\n${bullets(ranked.slice(0, 3).map(([category, total]) => `${category}: ${brl(total)} (${Math.round((total / expensesTotal) * 100)}% do total)`))}` : "Ainda não há compras lançadas neste mês.",
      billsRemaining > 0 ? `Ainda faltam ${brl(billsRemaining)} em boletos para fechar o mês${overdueCount ? `, com ${overdueCount} em atraso` : ""}.` : "Todos os boletos do mês estão quitados.",
      ranked[0] ? `O corte mais fácil está em ${ranked[0][0]}: cortar 20% aí libera ${brl(ranked[0][1] * 0.2)} por mês.` : null,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  if (promptId === "duplicate-radar" || /repetid|cobran|assinatura|juros/i.test(message ?? "")) {
    const counts = new Map();
    for (const expense of expenses) {
      const key = `${expense.description}`.toLowerCase().trim();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const repeated = [...counts.entries()].filter(([, count]) => count > 1);
    const subscriptions = subscriptionExpenses(expenses);
    const partial = bills.filter((bill) => billRemaining(bill) > 0 && toNumber(bill.paidAmount) > 0);

    return [
      repeated.length ? `Cobranças repetidas no mês:\n${bullets(repeated.map(([name, count]) => `${name} — ${count}x`))}` : "Nenhuma descrição repetida exatamente igual neste mês.",
      subscriptions.length ? `Assinaturas identificadas: ${brl(subscriptions.reduce((sum, item) => sum + toNumber(item.amount), 0))} em ${subscriptions.length} cobrança(s).` : "Não reconheci assinaturas pelo nome (Netflix, Spotify e afins).",
      partial.length ? `Atenção ao rotativo: ${bullets(partial.map((bill) => `${bill.creditor} com ${brl(billRemaining(bill))} em aberto`))}` : "Nenhum boleto com pagamento parcial — bom sinal.",
      "Para uma varredura de verdade, conecte a chave da Gemini: a busca cobre nomes de cobrança que não aparecem duas vezes iguais.",
    ].join("\n\n");
  }

  if (promptId === "debt-plan" || /plano|quitar|divida|dívida/i.test(message ?? "")) {
    const target = billsRemaining > 0 ? billsRemaining : openBills.reduce((sum, bill) => sum + billRemaining(bill), 0);
    if (target <= 0) return "Não há saldo em aberto nos boletos deste mês — nada para quitar agora.";

    const capacity = income > 0 ? Math.max(0, income - buckets.essentials - buckets.wants) : 0;
    const months = capacity > 0 ? Math.ceil(target / capacity) : null;

    return [
      `Saldo em aberto: ${brl(target)}${overdueCount ? ` (${overdueCount} já vencido)` : ""}.`,
      capacity > 0
        ? `Sobrando ${brl(capacity)} por mês, a quitação leva ${months} ${months === 1 ? "mês" : "meses"} sem juros novos.`
        : "Sem renda cadastrada não dá para calcular o prazo: informe a renda no painel para eu montar o calendário.",
      income > 0 && buckets.savings < income * 0.2
        ? `Sua sobra está em ${brl(buckets.savings)} (${Math.round((buckets.savings / income) * 100)}% da renda), abaixo dos 20% ideais.`
        : null,
      `Ordem sugerida: primeiro o que está vencido, depois o de maior juros — hoje seria ${billLabel(openBills[0])}.`,
      "Pague sempre acima do mínimo e nunca use o cartão para cobrir o próprio rotativo.",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  if (promptId === "can-i-buy" || /posso comprar|cabe comprar|dá para comprar|da para comprar/i.test(message ?? "")) {
    const amount = parseAmount(message) ?? 0;
    if (!amount || amount <= 0) {
      return "Me diga o valor: “posso comprar 350,00?” que eu avalio contra a sua renda e os compromissos do mês.";
    }
    const result = canIBuy(amount, snapshot, income);
    return [
      result.reason,
      `Compromissos do mês: ${brl(result.committed)} (gastos + boletos em aberto).`,
      income > 0 ? `Renda cadastrada: ${brl(income)}.` : "Cadastre a renda no termômetro 50/30/20 para uma avaliação completa.",
    ].join("\n\n");
  }

  if (promptId === "investment-sim" || /selic|cdi|render|investir|cdb/i.test(message ?? "")) {
    return [
      "Sem a chave da Gemini eu não pesquiso a Selic em tempo real — e não vou inventar a taxa.",
      "Com a IA conectada, a pergunta roda com busca web e volta com a taxa do dia e a fonte.",
      "A conta, para qualquer taxa anual i: 2.000 × [((1+i)^(1/12) − 1) / (1+i)^(1/12)] × ... (série de 12 aportes mensais). Aqui está a projeção com uma taxa de exemplo de 11% a.a.:",
      `• 12 aportes de R$ 2.000 a 11% a.a. ≈ ${brl(monthlySeries(2000, 0.11, 12))} ao final do período.`,
      "CDB de 100% do CDI rende praticamente o CDI; confira o IR (tabela regressiva) e a liquidez antes de escolher.",
    ].join("\n\n");
  }

  return [
    `Hoje tenho ${openBills.length} boleto(s) em aberto somando ${brl(billsRemaining)} e ${brl(expensesTotal)} em compras neste mês.`,
    state.cards.length ? `Limite livre nos cartões: ${brl(state.cards.reduce((sum, card) => sum + cardAvailable(card), 0))}.` : null,
    "Modo local ativo: respondo com os seus números. Para análise em linguagem natural, pesquisa da Selic e leitura de fotos, configure VITE_GEMINI_API_KEY.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function billsPaidOf(snapshot) {
  return round2(snapshot.paidInMonth ?? snapshot.billsPaid);
}

function billLabel(bill) {
  if (!bill) return "o primeiro da lista";
  const days = daysUntil(bill.dueDate);
  return `${bill.creditor} (${brl(billRemaining(bill))}, ${days < 0 ? "vencido" : `vence em ${days} dias`})`;
}

function monthlySeries(monthly, annualRate, months) {
  const rate = Math.pow(1 + annualRate, 1 / 12) - 1;
  let total = 0;
  for (let i = 0; i < months; i += 1) total = (total + monthly) * (1 + rate);
  return round2(total);
}

/** Dicionário de categorias exposto para o formulário de lançamento manual. */
export const CATEGORY_OPTIONS = Object.entries(CATEGORY_TREE).map(([category, subcategories]) => ({
  category,
  subcategories,
}));
