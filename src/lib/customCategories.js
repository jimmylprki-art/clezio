/**
 * Categorias criadas pela pessoa ("Contas de casa", "Fulano me deve"...),
 * cada uma com os próprios campos.
 *
 * - direction "pay": cada item é um boleto (entra em Contas, alarme, baixa com comprovante).
 * - direction "receive": cada item é dinheiro a receber (lista própria, alarme e
 *   recebimento com comprovante); não entra no saldo a pagar.
 */
import { round2, toISODay, toNumber, uid } from "./format.js";

export const FIELD_TYPES = [
  { id: "text", label: "Texto" },
  { id: "money", label: "Valor (R$)" },
  { id: "date", label: "Data" },
  { id: "number", label: "Número" },
  { id: "phone", label: "Telefone" },
  { id: "bool", label: "Sim / Não" },
];
const TYPE_IDS = new Set(FIELD_TYPES.map((type) => type.id));
export const MAX_FIELDS = 12;

export const DIRECTIONS = {
  pay: { label: "Eu pago", item: "conta", person: "Para quem pago", action: "Dar baixa" },
  receive: { label: "Me devem", item: "valor a receber", person: "Quem me deve", action: "Recebi" },
};

const cleanName = (value, max = 40) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function normalizeField(field) {
  return {
    id: field?.id || uid("field"),
    label: cleanName(field?.label, 30),
    type: TYPE_IDS.has(field?.type) ? field.type : "text",
  };
}

export function normalizeCustomCategory(input) {
  return {
    id: input?.id || uid("cat"),
    name: cleanName(input?.name),
    direction: input?.direction === "receive" ? "receive" : "pay",
    fields: (Array.isArray(input?.fields) ? input.fields : [])
      .map(normalizeField)
      .filter((field) => field.label)
      .slice(0, MAX_FIELDS),
  };
}

/** Erro para mostrar, ou "" se o nome serve. `taken` = nomes já usados (categorias do app e criadas). */
export function categoryNameError(name, taken, currentName = "") {
  const clean = cleanName(name);
  if (!clean) return "Dê um nome para a categoria.";
  const lower = (value) => cleanName(value).toLocaleLowerCase("pt-BR");
  if (lower(clean) !== lower(currentName) && taken.some((other) => lower(other) === lower(clean))) {
    return "Já existe uma categoria com esse nome.";
  }
  return "";
}

/** Valores dos campos: só os da categoria, no formato do tipo. */
export function cleanExtra(fields, extra) {
  const out = {};
  for (const field of fields ?? []) {
    const raw = extra?.[field.id];
    if (raw === undefined || raw === null || raw === "") continue;
    if (field.type === "bool") out[field.id] = Boolean(raw);
    else if (field.type === "money" || field.type === "number") {
      const n = round2(toNumber(raw));
      if (Number.isFinite(n)) out[field.id] = n;
    } else out[field.id] = String(raw).slice(0, 200);
  }
  return out;
}

/** Valor a receber: mesmo formato de um boleto (para reaproveitar baixa, alarme e duplicidade). */
export function normalizeReceivable(input) {
  const total = round2(toNumber(input?.totalAmount));
  const paid = round2(toNumber(input?.paidAmount));
  return {
    id: input?.id || uid("rec"),
    creditor: cleanName(input?.creditor, 80) || "Sem nome",
    category: cleanName(input?.category) || "A receber",
    subcategory: "",
    totalAmount: total,
    paidAmount: Math.min(paid, total),
    dueDate: String(input?.dueDate ?? toISODay()).slice(0, 10),
    notes: String(input?.notes ?? "").slice(0, 500),
    payments: Array.isArray(input?.payments) ? input.payments : [],
    customCategoryId: input?.customCategoryId ?? null,
    photoId: input?.photoId ? String(input.photoId) : null,
    extra: input?.extra && typeof input.extra === "object" ? input.extra : {},
    barcode: "",
    alertsSent: {},
  };
}

/** Texto de um campo para mostrar no cartão do item. */
export function formatFieldValue(field, value, brl) {
  if (value === undefined || value === null || value === "") return "";
  switch (field.type) {
    case "money":
      return brl(value);
    case "bool":
      return value ? "Sim" : "Não";
    case "date": {
      const [y, m, d] = String(value).slice(0, 10).split("-");
      return d ? `${d}/${m}/${y}` : String(value);
    }
    default:
      return String(value);
  }
}

/** Id da categoria criada pela pessoa com este nome (só as de pagar), ou null. */
export function customCategoryIdFor(customCategories, name) {
  return (customCategories ?? []).find((cat) => cat.direction === "pay" && cat.name === name)?.id ?? null;
}

/* ---------------------------------------------- dívida dita ao Secretário */

const foldName = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Categoria criada na hora quando a pessoa ainda não tem nenhuma do tipo. */
export const DEFAULT_DEBT_CATEGORY = { receive: "Me devem", pay: "Eu devo" };

/**
 * Onde lançar a dívida dita ao Secretário: a categoria do mesmo tipo que
 * leva o nome da pessoa ("James me deve"), senão a padrão ("Me devem" /
 * "Eu devo"), senão a única do tipo. null = criar a padrão.
 */
export function debtCategoryFor(customCategories, direction, person) {
  const mine = (customCategories ?? []).filter((cat) => cat.direction === direction);
  const who = foldName(person);
  return (
    (who ? mine.find((cat) => ` ${foldName(cat.name)} `.includes(` ${who} `)) : null) ??
    mine.find((cat) => foldName(cat.name) === foldName(DEFAULT_DEBT_CATEGORY[direction])) ??
    (mine.length === 1 ? mine[0] : null)
  );
}
