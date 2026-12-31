/**
 * Frase falada ou digitada que é um lançamento ("gastei 42,90 no mercado",
 * "boleto do xis 300 dia 10"): o app monta a ficha para conferir, sem depender da
 * IA. Pergunta e frase sem valor seguem para a conversa.
 */
import { normName } from "./duplicates.js";
import { parseAmount, parseEntry } from "./localAdvisor.js";

const ENTRY = /\b(gastei|paguei|comprei|custou|gasto|compra|abasteci|lanc\w*|cadastr\w*|registr\w*|anot\w*|boleto|conta|fatura|parcela|vence\w*)\b/;
const NOT_ENTRY = /\?|\b(quanto|quantos|quantas|qual|quais|posso|quando|onde|como|sera|tenho|falta|faltam|sobra|recebi|devo|devem|deve|devendo|medeve|medef|emprest\w*|apagar?|exclui\w*|remov\w*|mostr\w*|list\w*|explica\w*|resum\w*|porque|dica\w*)\b|\bo que\b|\bpor que\b/;
/** Verbo de gasto: a data dita é a do gasto, não um vencimento. */
const SPENT = /\b(gastei|paguei|comprei|custou|gasto|compra|abasteci)\b/;

/** Sobra alguma palavra de verdade tirando valor e números? ("50.00 gasolina iFood" → sim). */
const hasWords = (text) =>
  normName(String(text).replace(/r\$\s*[\d.,]+/gi, " ")).split(" ").some((token) => token.length >= 3 && !/\d/.test(token));

/**
 * Lançamento dito do jeito da pessoa: com verbo ("gastei 150 no mercado") ou
 * só valor e o que foi ("50.00 gasolina iFood"). Pergunta segue para a conversa.
 */
export function isEntryText(text) {
  const raw = normName(text);
  if (NOT_ENTRY.test(raw) || String(text).includes("?")) return false;
  if (!(parseAmount(text) > 0)) return false;
  return ENTRY.test(raw) || hasWords(text);
}

/** Frase de gasto sem valor ("gastei no mercado hoje"): o app pergunta só o valor. */
export function isEntryWithoutAmount(text) {
  const raw = normName(text);
  return SPENT.test(raw) && !NOT_ENTRY.test(raw) && !String(text).includes("?") && !(parseAmount(text) > 0);
}

/** Frase com verbo de gasto (não vira compromisso na agenda). */
export const isSpendingText = (text) => SPENT.test(normName(text));

const GENERIC = new Set(["conta", "contas", "boleto", "boletos", "de", "da", "do", "das", "dos", "e", "a", "o", "ou", "pagar", "minha", "minhas"]);
/** O ditado escreve "xis" como "x". */
const word = (token) => (token === "x" ? "xis" : token.replace(/(?<=\w{3})s$/, ""));
const keyWords = (name) => normName(name).split(" ").filter((t) => t && !GENERIC.has(t)).map(word);

/** Categoria criada pela pessoa citada na frase: "conta de casa" → "Contas de casa". */
export function spokenCategory(text, customCategories) {
  const said = new Set(normName(text).split(" ").map(word));
  return (
    (customCategories ?? [])
      .filter((cat) => cat.direction === "pay")
      .map((cat) => ({ cat, words: keyWords(cat.name) }))
      .filter(({ words }) => words.length && words.every((w) => said.has(w)))
      .sort((a, b) => b.words.length - a.words.length)[0]?.cat ?? null
  );
}

export function entryFromText(text, { cards, customCategories, categoryTree } = {}) {
  const parsed = parseEntry(text, { cards });
  const custom = spokenCategory(text, customCategories);
  if (!custom) return parsed;
  const drop = new Set(keyWords(custom.name));
  const clean = (value) => String(value ?? "").split(/\s+/).filter((t) => !drop.has(word(normName(t)))).join(" ").trim();
  const name = clean(parsed.creditor ?? parsed.description);
  return {
    ...parsed,
    category: custom.name,
    subcategory: categoryTree?.[custom.name]?.[0] ?? "Outros",
    description: name || custom.name,
    creditor: parsed.kind === "bill" ? name || custom.name : parsed.creditor,
  };
}
