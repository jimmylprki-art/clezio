/**
 * Lançamentos externos → Clézio, e status do Clézio → formulário.
 *
 * Funções puras: a parte de rede fica em `externalSync.js` e o estado no
 * provider. Um lançamento vira um pagamento em aberto (mesmo modelo de
 * boleto), marcado com `externalId` para nunca entrar duas vezes.
 */
import { findDuplicateBill } from "./duplicates.js";
import { billPaid, billTotal, isBillSettled, paymentHistory } from "./finance.js";
import { round2, uid } from "./format.js";
import { categoryFor, normalizePerson } from "./team.js";
import { normalizeBill } from "../state/initialState.js";

const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Adivinha o tipo da chave Pix para o cadastro do fornecedor novo. */
export function guessPixKeyType(key) {
  const value = String(key ?? "").trim();
  if (!value) return "cpf";
  if (value.includes("@")) return "email";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return "random";
  const digits = value.replace(/\D/g, "");
  if (value.startsWith("+") || (digits.length >= 10 && digits.length <= 13 && /[()\s-]/.test(value) && digits.length !== 11)) return "phone";
  if (digits.length === 14) return "cnpj";
  if (digits.length === 11) return "cpf";
  return "random";
}

function findPerson(entry, people) {
  if (entry.payeeId) {
    const byId = people.find((person) => person.id === entry.payeeId);
    if (byId) return byId;
  }
  if (entry.kind !== "supplier") return null;
  const name = fold(entry.payeeName);
  return people.find((person) => person.kind === "supplier" && fold(person.name) === name) ?? null;
}

/**
 * Converte um lançamento da caixa de entrada num pagamento em aberto.
 * Fornecedor sem cadastro vira `newPerson`; funcionário que sumiu do
 * cadastro entra sem vínculo (o pagamento não se perde).
 */
export function entryToBill(entry, people) {
  let person = findPerson(entry, people);
  let newPerson = null;
  if (!person && entry.kind === "supplier") {
    newPerson = normalizePerson({
      id: uid("person"),
      name: entry.payeeName,
      kind: "supplier",
      pixKey: entry.pixKey,
      pixKeyType: guessPixKeyType(entry.pixKey),
      preferredMethod: entry.method,
      notes: `Cadastro criado por lançamento de ${entry.submittedBy || "funcionário"}.`,
    });
    person = newPerson;
  }

  const bill = normalizeBill({
    id: uid("bill"),
    creditor: person?.name ?? entry.payeeName,
    ...categoryFor(entry.kind),
    totalAmount: entry.amount,
    paidAmount: 0,
    dueDate: entry.dueDate,
    notes: entry.description || "",
    payeeId: person?.id ?? null,
    paymentMethod: entry.method,
    externalId: entry.id,
    externalMeta: {
      submittedBy: entry.submittedBy || "",
      createdAt: entry.createdAt,
      method: entry.method,
      pixKey: entry.pixKey || "",
      boletoCode: entry.boletoCode || "",
      hasPhoto: Boolean(entry.hasPhoto),
    },
    alertsSent: {},
  });
  return { bill, newPerson };
}

/**
 * Junta os lançamentos ao estado. Idempotente: o que já tem `externalId` no
 * estado não entra de novo, mas volta em `importedIds` para confirmar no
 * Worker (a confirmação anterior pode ter falhado).
 */
export function mergeImported(state, entries) {
  const known = new Set(state.bills.map((bill) => bill.externalId).filter(Boolean));
  const importedIds = [];
  let people = state.people ?? [];
  const bills = [];

  for (const entry of entries) {
    importedIds.push(entry.id);
    if (known.has(entry.id)) continue;
    const { bill, newPerson } = entryToBill(entry, people);
    // Boleto que já existe (mesmo código de barras) não entra de novo.
    const code = bill.externalMeta?.boletoCode;
    if (code && findDuplicateBill([...bills, ...state.bills], { barcode: code })) {
      known.add(entry.id);
      continue;
    }
    if (newPerson) people = [...people, newPerson];
    bills.push(bill);
    known.add(entry.id);
  }

  if (!bills.length) return { state, importedIds };
  return { state: { ...state, people, bills: [...bills, ...state.bills] }, importedIds };
}

/** Status que o formulário mostra para um pagamento que veio do link. */
export function billStatusUpdate(bill, { cancelled = false } = {}) {
  if (!bill?.externalId) return null;
  const paid = round2(Math.min(billPaid(bill), billTotal(bill)));
  if (cancelled) return { id: bill.externalId, status: "cancelled", paidAmount: paid, paidAt: null };
  const dated = paymentHistory(bill).filter((payment) => payment.date);
  const paidAt = paid > 0 ? (dated.at(-1)?.date ?? null) : null;
  const status = isBillSettled(bill) ? "paid" : paid > 0 ? "partial" : "pending";
  return { id: bill.externalId, status, paidAmount: paid, paidAt };
}

/** Lista de quem recebe para o formulário: só ativos; chave Pix só de fornecedor. */
export function payeesForPublish(people) {
  return (people ?? [])
    .filter((person) => person.active !== false)
    .map((person) => ({
      id: person.id,
      name: person.name,
      kind: person.kind,
      preferredMethod: person.preferredMethod ?? "pix",
      ...(person.kind === "supplier" && person.pixKey ? { pixKey: person.pixKey } : {}),
    }));
}

const statusKey = (update) => `${update.status}|${update.paidAmount}|${update.paidAt ?? ""}`;

/** Mapa externalId → status atual, a partir dos pagamentos do estado. */
export function statusMap(bills) {
  const map = new Map();
  for (const bill of bills ?? []) {
    const update = billStatusUpdate(bill);
    if (update) map.set(update.id, update);
  }
  return map;
}

/**
 * O que mudou entre duas leituras e precisa ir para o formulário.
 * Pagamento que SUMIU não vira "cancelado" aqui: sair da conta, reiniciar ou
 * trocar de estado também somem com tudo. Cancelado só sai da ação de excluir.
 * Recém-importado e ainda pendente também não vai: o formulário já mostra.
 */
export function statusChanges(previous, current) {
  const changes = [];
  for (const [id, update] of current) {
    const before = previous.get(id);
    if (!before) {
      if (update.status !== "pending") changes.push(update);
      continue;
    }
    if (statusKey(before) !== statusKey(update)) changes.push(update);
  }
  return changes;
}


/* --------------------------------------------- cadastros enviados pelo link */

const dmy = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "");

/**
 * Junta os cadastros do link ao estado. Pessoa nova entra no cadastro. Para
 * quem já existe, o que estava em branco (chave, telefone, CPF/CNPJ) é
 * preenchido; chave Pix DIFERENTE da que já existe não troca sozinha: vai
 * para `keyChanges`, e só vale depois que o dono aceita (segurança contra
 * troca de chave de quem recebe).
 */
export function mergeRegistrations(state, registrations) {
  const importedIds = [];
  let people = state.people ?? [];
  let keyChanges = state.keyChanges ?? [];
  let changed = false;
  const known = new Set(keyChanges.map((item) => item.id));

  for (const reg of registrations ?? []) {
    importedIds.push(reg.id);
    if (known.has(reg.id)) continue;
    const by = reg.submittedBy || "funcionário";
    const person =
      (reg.payeeId && people.find((p) => p.id === reg.payeeId)) ||
      people.find((p) => p.kind === reg.kind && fold(p.name) === fold(reg.name)) ||
      null;
    if (!person) {
      people = [
        ...people,
        normalizePerson({
          id: uid("person"),
          name: reg.name,
          kind: reg.kind,
          pixKey: reg.pixKey,
          pixKeyType: guessPixKeyType(reg.pixKey),
          phone: reg.phone,
          document: reg.document,
          notes: [reg.notes, `Cadastrado pelo link por ${by} em ${dmy(reg.createdAt)}.`].filter(Boolean).join(" "),
        }),
      ];
      changed = true;
      continue;
    }
    const patch = {};
    if (reg.phone && !person.phone) patch.phone = reg.phone;
    if (reg.document && !person.document) patch.document = reg.document;
    if (reg.pixKey && !person.pixKey) {
      patch.pixKey = reg.pixKey;
      patch.pixKeyType = guessPixKeyType(reg.pixKey);
    }
    if (Object.keys(patch).length) {
      people = people.map((p) => (p.id === person.id ? normalizePerson({ ...p, ...patch }) : p));
      changed = true;
    }
    if (reg.pixKey && person.pixKey && reg.pixKey.trim() !== person.pixKey.trim()) {
      keyChanges = [
        ...keyChanges,
        {
          id: reg.id,
          personId: person.id,
          personName: person.name,
          oldKey: person.pixKey,
          pixKey: reg.pixKey,
          pixKeyType: guessPixKeyType(reg.pixKey),
          submittedBy: reg.submittedBy || "",
          createdAt: reg.createdAt,
        },
      ];
      known.add(reg.id);
      changed = true;
    }
  }
  if (!changed) return { state, importedIds };
  return { state: { ...state, people, keyChanges }, importedIds };
}
