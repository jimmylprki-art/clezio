/**
 * Frase livre do Secretário: data dita de qualquer jeito e dívida com pessoa.
 *
 * Ninguém fala no formato "gastei R$ 150,00 no mercado dia 31/12". Aqui ficam
 * as regras para entender o que a pessoa disse do jeito dela:
 *  - data: "31/12", "dia 31", "31 de dezembro", "ontem"; sem data = hoje;
 *  - dívida: "o James me deve 50", "estou devendo 200 pro James",
 *    "gastei 150 no mercado, James deve" → Me devem / Eu pago, com o nome.
 */
import { parseAmount } from "./localAdvisor.js";

const pad2 = (n) => String(n).padStart(2, "0");
const isoOf = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTH_RE = "(jan(?:eiro)?|fev(?:ereiro)?|mar(?:co)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)";
const monthIndex = (word) => MONTHS.findIndex((month) => month.startsWith(String(word).slice(0, 3)));

/** Dia N do mês, limitado ao último dia (dia 31 em novembro = 30/11). */
function dayOf(year, month, day) {
  const last = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, last), 12);
}

const shift = (today, days) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 12);

/**
 * Data dita na frase, ou null se a pessoa não falou data.
 * `past: true` (gasto, dívida): data sem ano que cairia no futuro é do ano/mês passado.
 * `past: false` (vencimento): data sem ano que já passou é do próximo ano/mês.
 */
export function parseSpokenDate(text, today = new Date(), { past = true } = {}) {
  const raw = fold(text);
  const todayIso = isoOf(today);
  const pick = (date, step) => {
    // step: "year" ou "month" — para onde andar quando a data cai do lado errado de hoje
    let value = date;
    if (past && isoOf(value) > todayIso) {
      value = step === "year" ? dayOf(value.getFullYear() - 1, value.getMonth(), value.getDate()) : dayOf(today.getFullYear(), today.getMonth() - 1, value.getDate());
    } else if (!past && isoOf(value) < todayIso) {
      value = step === "year" ? dayOf(value.getFullYear() + 1, value.getMonth(), value.getDate()) : dayOf(today.getFullYear(), today.getMonth() + 1, value.getDate());
    }
    return isoOf(value);
  };

  const full = raw.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (full) {
    const day = Number(full[1]);
    const month = Number(full[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (full[3]) {
        let year = Number(full[3]);
        if (year < 100) year += 2000;
        return isoOf(dayOf(year, month - 1, day));
      }
      return pick(dayOf(today.getFullYear(), month - 1, day), "year");
    }
  }

  const named = raw.match(new RegExp(`\\b(?:dia\\s+)?(\\d{1,2})\\s*(?:de\\s+)?${MONTH_RE}\\b(?:\\s+(?:de\\s+)?(\\d{4}))?`));
  if (named) {
    const day = Number(named[1]);
    const month = monthIndex(named[2]);
    if (day >= 1 && day <= 31 && month >= 0) {
      if (named[3]) return isoOf(dayOf(Number(named[3]), month, day));
      return pick(dayOf(today.getFullYear(), month, day), "year");
    }
  }

  const dayOnly = raw.match(/\bdia\s+(\d{1,2})\b/);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    if (day >= 1 && day <= 31) return pick(dayOf(today.getFullYear(), today.getMonth(), day), "month");
  }

  if (/\banteontem\b/.test(raw)) return isoOf(shift(today, -2));
  if (/\bontem\b/.test(raw)) return isoOf(shift(today, -1));
  if (/\bamanha\b/.test(raw)) return isoOf(shift(today, 1));
  if (/\bhoje\b/.test(raw)) return todayIso;
  return null;
}

/** Tira da frase o trecho de data (para não virar nome nem descrição). */
export function stripDates(text) {
  return String(text ?? "")
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/g, " ")
    .replace(new RegExp(`\\b(?:dia\\s+)?\\d{1,2}\\s*(?:de\\s+)?${MONTH_RE}\\b(?:\\s+(?:de\\s+)?\\d{4})?`, "gi"), " ")
    .replace(/\bdia\s+\d{1,2}\b/gi, " ")
    .replace(/\b(anteontem|ontem|hoje|amanh[aã])\b/gi, " ");
}

/* ------------------------------------------------------------------ dívidas */

/** Palavras que nunca são o nome da pessoa. */
const STOP = new Set(
  (
    "a o as os um uma uns umas de da do das dos no na nos nas em pro pra pros pras para ao aos à com por que e ou " +
    "me eu ele ela eles elas voce vc meu minha seu sua dele dela " +
    "ta tá esta está estou to tô ficou fiquei vai vou tenho tem deve devem devo devendo deveu emprestei emprestou emprestado " +
    "pagar paguei pago pagou gastei comprei custou gasto compra reais real conto contos valor dinheiro pix " +
    "hoje ontem anteontem amanha amanhã dia mes mês semana ano mais menos tambem também so só ja já ainda " +
    // contas e lugares não são gente: "tenho que pagar a luz" não é dívida com a "Luz"
    "luz agua água internet aluguel boleto boletos conta contas fatura cartao cartão condominio condomínio iptu " +
    "mercado supermercado gasolina posto farmacia farmácia ifood banco loja escola"
  ).split(" "),
);

const MONTH_WORDS = new Set([...MONTHS, "jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]);

const isNameToken = (token) => {
  const clean = String(token ?? "").replace(/[.,;:!?()"']/g, "");
  if (!clean || clean.length < 2) return false;
  if (/\d/.test(clean) || /^r\$/i.test(clean)) return false;
  const lower = fold(clean);
  if (STOP.has(lower) || MONTH_WORDS.has(lower)) return false;
  return /^[\p{L}'-]+$/u.test(clean);
};

const isCapitalized = (token) => /^\p{Lu}/u.test(String(token ?? "").replace(/^["'(]/, ""));

const capitalize = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toLocaleUpperCase("pt-BR") + part.slice(1))
    .join(" ");

const cleanToken = (token) => token.replace(/[.,;:!?()"']/g, "");

/**
 * Nome antes da posição `end` (exclusiva). Nome de várias palavras só quando
 * escrito com maiúscula ("James Silva"); em minúsculas fica só a palavra mais
 * perto ("150 no mercado james deve" → James, não "Mercado James").
 */
function nameBefore(tokens, end) {
  const out = [];
  for (let i = end - 1; i >= 0 && out.length < 3; i -= 1) {
    if (!isNameToken(tokens[i])) break;
    if (out.length && !(isCapitalized(tokens[i]) && isCapitalized(out[0]))) break;
    out.unshift(cleanToken(tokens[i]));
  }
  return out;
}

/** Nome a partir da posição `start`, pulando "o/a/do/da"; mesma regra das maiúsculas. */
function nameAfter(tokens, start) {
  let i = start;
  while (i < tokens.length && ["o", "a", "do", "da", "de", "seu", "sua", "dona", "senhor", "sr", "sra"].includes(fold(cleanToken(tokens[i])))) i += 1;
  const out = [];
  for (; i < tokens.length && out.length < 3; i += 1) {
    if (!isNameToken(tokens[i])) break;
    if (out.length && !(isCapitalized(tokens[i]) && isCapitalized(out[0]))) break;
    out.push(cleanToken(tokens[i]));
  }
  return out;
}

const PREP = new Set(["pro", "pra", "para", "ao", "a", "à", "com", "do", "da", "de", "pros", "pras", "aos", "as"]);

/**
 * Regras, em ordem. `before`: o nome vem antes da expressão ("James me deve").
 * `after`: o nome vem depois, logo após uma preposição ("devo pro James").
 */
const RULES = [
  // "medeve"/"medef": o ditado do celular às vezes junta "me deve".
  { direction: "receive", re: /\b(me deve|me devem|medeve|medef|me dev|ta me devendo|tá me devendo|esta me devendo|está me devendo|ficou me devendo|vai me pagar|me paga|tem que me pagar)\b/, side: "before" },
  { direction: "receive", re: /\b(emprestei|adiantei|paguei pro|paguei pra|paguei para)\b/, side: "after" },
  { direction: "receive", re: /\b(receber do|receber da|receber de|cobrar do|cobrar da|cobrar o|cobrar a)\b/, side: "afterPlain" },
  { direction: "pay", re: /\b(me emprestou|me adiantou)\b/, side: "before" },
  { direction: "pay", re: /\b(devo|to devendo|tô devendo|estou devendo|fiquei devendo|tenho que pagar|preciso pagar|peguei emprestado)\b/, side: "after" },
  // "James deve" (sem "me"): é ele que deve para mim.
  { direction: "receive", re: /\b(deve|devendo)\b/, side: "before" },
];

/** Pergunta não é lançamento: "quanto o James me deve?". */
const QUESTION = /\?|^\s*(quanto|quantos|qual|quais|quem|como|onde|quando|sera|será)\b/i;

/**
 * Dívida com pessoa dita livremente, ou null.
 * @returns {{direction: "receive"|"pay", person: string, amount: number, date: string|null, description: string} | null}
 */
export function parseDebt(text, today = new Date()) {
  const original = String(text ?? "").trim();
  if (!original || QUESTION.test(original)) return null;
  const folded = fold(original);

  for (const rule of RULES) {
    const match = rule.re.exec(folded);
    if (!match) continue;
    // Posição em tokens: conta os tokens antes do início do trecho.
    const tokens = original.split(/\s+/);
    const foldedTokens = folded.split(/\s+/);
    const startToken = folded.slice(0, match.index).split(/\s+/).filter(Boolean).length;
    const phraseTokens = match[0].split(/\s+/).length;
    let name = [];
    if (rule.side === "before") {
      name = nameBefore(tokens, startToken);
    } else {
      let next = startToken + phraseTokens;
      // "devo 200 pro James" / "devo pro James 200": pula valor e preposição.
      while (next < tokens.length && (/\d/.test(tokens[next]) || /^r\$/i.test(tokens[next]) || ["reais", "real", "conto", "contos"].includes(foldedTokens[next]))) next += 1;
      if (rule.side === "after" && next < tokens.length && PREP.has(foldedTokens[next])) next += 1;
      else if (rule.side === "after" && !/paguei/.test(match[0])) {
        // "devo o James" sem preposição também vale; "emprestei 50" sem nome, não.
      }
      name = nameAfter(tokens, next);
    }
    if (!name.length) continue;

    const person = capitalize(name.join(" "));
    const amount = parseAmount(original) ?? 0;
    const date = parseSpokenDate(original, today, { past: true });
    const description = describeDebt(original, [match[0], ...name]);
    return { direction: rule.direction, person, amount, date, description };
  }
  return null;
}

const FILLER = /\b(gastei|paguei|comprei|custou|foi|deu|no|na|nos|nas|de|do|da|dos|das|em|por|pro|pra|para|com|o|a|os|as|ao|aos|e|me|eu|reais|real|conto|contos|ta|tá|esta|está|estou|to|tô|ficou|fiquei|vai|deve|devem|devo|devendo|emprestei|emprestou|emprestado|peguei|pagar|pago|tenho|que|preciso|receber|cobrar|valor|dinheiro|r)\b/gi;

/** O que sobra da frase depois de tirar valor, data, nome e a expressão da dívida. */
function describeDebt(text, remove) {
  let rest = stripDates(text)
    .replace(/r\$\s*[\d.,]+/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)*\b/g, " ");
  for (const piece of remove) {
    rest = rest.replace(new RegExp(piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  }
  rest = fold(rest).replace(FILLER, " ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : "";
}
