import { parseMoney, round2 } from "./format.js";

/**
 * Leitura de extrato/fatura (OFX ou CSV) para conciliação (dossiê 5.6).
 *
 * Funções puras: recebem o texto do arquivo e devolvem lançamentos
 * normalizados { date (ISO), description, amount (positivo), type }.
 * A importação em si (dedupe, gravação) fica no componente.
 */

const OFX_DATE = /^(\d{4})(\d{2})(\d{2})/;

export function parseOfxDate(raw) {
  const match = String(raw ?? "").trim().match(OFX_DATE);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function parseOFX(text) {
  const result = [];
  const blocks = String(text ?? "").match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) ?? [];
  for (const block of blocks) {
    const get = (tag) => {
      const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, "i"));
      return m ? m[1].trim() : "";
    };
    // OFX usa ponto, mas há bancos brasileiros que exportam com vírgula.
    const amount = parseMoney(get("TRNAMT"));
    if (amount === null || amount === 0) continue;
    const memo = get("MEMO") || get("NAME") || get("PAYEEID") || "Lançamento";
    const date = parseOfxDate(get("DTPOSTED"));
    if (!date) continue;
    result.push({
      date,
      description: memo,
      amount: Math.abs(amount),
      type: amount < 0 ? "debit" : "credit",
    });
  }
  return result;
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function detectDelimiter(text) {
  const firstLine = String(text ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "";
  const commas = (firstLine.match(/,/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  return semis > commas ? ";" : ",";
}

function normalizeCsvDate(raw) {
  const v = String(raw ?? "").trim();
  // ISO already
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  // dd/mm/yyyy or dd-mm-yyyy
  const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    const [, d, mo, y] = m;
    const year = y.length === 2 ? `20${y}` : y;
    return `${year}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  // yyyymmdd
  const m2 = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`;
  return null;
}

/**
 * "1.234,56" (Inter, Itaú), "-42.90" (Nubank), "R$ 10,00", "(123,45)".
 * Antes os pontos eram sempre removidos: "42.90" do Nubank virava 4290.
 */
function normalizeCsvAmount(raw) {
  return parseMoney(String(raw ?? ""));
}

export function parseCSV(text) {
  const lines = String(text ?? "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const delimiter = detectDelimiter(text);
  const header = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
  // Cada coluna é usada uma vez só, na ordem de prioridade dos nomes:
  // "Data Lançamento" é a data, não a descrição, mesmo contendo "lanç".
  const taken = new Set();
  const idx = (names) => {
    for (const name of names) {
      const found = header.findIndex((h, i) => !taken.has(i) && h.includes(name));
      if (found >= 0) {
        taken.add(found);
        return found;
      }
    }
    return -1;
  };

  const dateIdx = idx(["data", "date", "dt"]);
  const debitIdx = idx(["debito", "débito", "debit", "saida", "saída"]);
  const creditIdx = idx(["credito", "crédito", "credit", "entrada"]);
  const amountIdx = idx(["valor", "amount", "value"]);
  const descIdx = idx(["descri", "desc", "estabelec", "title", "título", "titulo", "hist", "memo", "lanç", "lanc"]);

  if (dateIdx < 0 || descIdx < 0) return [];
  const cardStatement = header[descIdx] === "title" && amountIdx >= 0;

  const result = [];
  for (const line of lines.slice(1)) {
    const cols = splitCsvLine(line, delimiter);
    const date = normalizeCsvDate(cols[dateIdx]);
    if (!date) continue;
    const description = cols[descIdx] || "Lançamento";

    let amount = null;
    let type = "debit";
    if (amountIdx >= 0) {
      amount = normalizeCsvAmount(cols[amountIdx]);
      // Fatura de cartão (ex.: Nubank "date,title,amount"): compra vem positiva.
      type = cardStatement ? (amount > 0 ? "debit" : "credit") : amount < 0 ? "debit" : "credit";
      amount = Math.abs(amount ?? 0);
    } else if (debitIdx >= 0 || creditIdx >= 0) {
      const debit = debitIdx >= 0 ? normalizeCsvAmount(cols[debitIdx]) : null;
      const credit = creditIdx >= 0 ? normalizeCsvAmount(cols[creditIdx]) : null;
      if (debit && debit > 0) { amount = debit; type = "debit"; }
      else if (credit && credit > 0) { amount = credit; type = "credit"; }
    }
    if (!amount || amount <= 0) continue;
    result.push({ date, description, amount, type });
  }
  return result;
}

export function parseStatement(text) {
  const t = String(text ?? "");
  if (/<OFX/i.test(t) || /<STMTTRN>/i.test(t)) return parseOFX(t);
  return parseCSV(t);
}

export function statementSummary(items) {
  const debits = items.filter((i) => i.type === "debit");
  const credits = items.filter((i) => i.type === "credit");
  return {
    total: items.length,
    debits: debits.length,
    credits: credits.length,
    debitAmount: round2(debits.reduce((s, i) => s + i.amount, 0)),
    creditAmount: round2(credits.reduce((s, i) => s + i.amount, 0)),
  };
}

/**
 * Conciliação: separa o que já existe nos lançamentos (mesmo dia, mesmo valor
 * e mesma descrição) do que é novo. Repetições dentro do próprio arquivo
 * continuam valendo — duas compras iguais no mesmo dia são duas compras.
 */
export function dedupeStatement(items, expenses = []) {
  const keyOf = (date, amount, description) =>
    `${String(date).slice(0, 10)}|${round2(amount).toFixed(2)}|${String(description ?? "").trim().toLowerCase()}`;
  const existing = new Map();
  for (const expense of expenses) {
    const key = keyOf(expense.date, expense.amount, expense.description);
    existing.set(key, (existing.get(key) ?? 0) + 1);
  }
  const fresh = [];
  const duplicates = [];
  for (const item of items) {
    const key = keyOf(item.date, item.amount, item.description);
    const left = existing.get(key) ?? 0;
    if (left > 0) {
      existing.set(key, left - 1);
      duplicates.push(item);
    } else {
      fresh.push(item);
    }
  }
  return { fresh, duplicates };
}
