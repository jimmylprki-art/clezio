import { round2 } from "./format.js";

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
    const amount = Number(get("TRNAMT").replace(",", "."));
    if (!Number.isFinite(amount) || amount === 0) continue;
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

function normalizeCsvAmount(raw) {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  // (123,45) -> negative
  const negative = /^\(.*\)$/.test(v);
  const cleaned = v.replace(/[()]/g, "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return negative ? -Math.abs(n) : n;
}

export function parseCSV(text) {
  const lines = String(text ?? "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const delimiter = detectDelimiter(text);
  const header = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const idx = (names) => header.findIndex((h) => names.some((n) => h.includes(n)));

  const dateIdx = idx(["data", "date", "dt"]);
  const descIdx = idx(["desc", "hist", "memo", "lanç", "lanc", "estabelec"]);
  const amountIdx = idx(["valor", "amount", "value"]);
  const debitIdx = idx(["debit", "debito", "débito", "saida", "saída"]);
  const creditIdx = idx(["credit", "credito", "crédito", "entrada"]);

  if (dateIdx < 0 || descIdx < 0) return [];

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
      type = amount < 0 ? "debit" : "credit";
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

// round2 imported at top of file
