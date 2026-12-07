/**
 * Armazenamento dos lançamentos externos.
 * Produção: D1 (banco SQLite grátis do Cloudflare). Testes: memória.
 * As duas implementações têm a mesma interface.
 */

const FORM_WINDOW_DAYS = 60;
const OPEN = new Set(["pending", "partial"]);

const formView = (entry) => ({
  id: entry.id,
  createdAt: entry.createdAt,
  submittedBy: entry.submittedBy,
  kind: entry.kind,
  payeeName: entry.payeeName,
  amount: entry.amount,
  dueDate: entry.dueDate,
  method: entry.method,
  description: entry.description,
  hasPhoto: entry.hasPhoto,
  status: entry.status,
  paidAmount: entry.paidAmount,
  paidAt: entry.paidAt,
});

const ownerView = (entry) => {
  const { photo, ownerUid, ...rest } = entry;
  void photo;
  void ownerUid;
  return rest;
};

const cutoffISO = (now) => new Date(now.getTime() - FORM_WINDOW_DAYS * 86_400_000).toISOString();
const byDue = (a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.createdAt < b.createdAt ? -1 : 1);

/**
 * Cada conta (owner) tem a sua caixa, a sua lista de quem recebe e o seu link.
 * owner "" = o dono original (chave OWNER_KEY / link SUBMIT_CODE), cujos
 * lançamentos antigos não têm conta marcada.
 */
export function createMemoryStore() {
  const entries = new Map();
  const payees = new Map();
  const links = new Map(); // code → { uid, revoked }
  const flags = new Map();
  const mine = (owner) => (e) => (e.ownerUid ?? "") === owner;
  return {
    async insertEntry(owner, entry) {
      entries.set(entry.id, { ...entry, ownerUid: owner });
    },
    /** Formulário: últimos 60 dias + qualquer coisa ainda em aberto. Sem foto nem chave Pix. */
    async listForForm(owner, now = new Date()) {
      const cutoff = cutoffISO(now);
      return [...entries.values()]
        .filter(mine(owner))
        .filter((e) => e.createdAt >= cutoff || OPEN.has(e.status))
        .sort(byDue)
        .map(formView);
    },
    async listPending(owner) {
      return [...entries.values()]
        .filter(mine(owner))
        .filter((e) => !e.importedAt && e.status !== "cancelled")
        .sort(byDue)
        .map(ownerView);
    },
    async markImported(owner, ids, at) {
      for (const id of ids) {
        const entry = entries.get(id);
        if (entry && mine(owner)(entry) && !entry.importedAt) entry.importedAt = at;
      }
    },
    async setStatus(owner, updates) {
      for (const update of updates) {
        const entry = entries.get(update.id);
        if (!entry || !mine(owner)(entry)) continue;
        entry.status = update.status;
        entry.paidAmount = update.paidAmount;
        entry.paidAt = update.paidAt;
        // O dono já conhece o lançamento: não volta para a caixa de entrada.
        entry.importedAt ??= new Date().toISOString();
      }
    },
    async getPhoto(owner, id) {
      const entry = entries.get(id);
      return entry && mine(owner)(entry) ? (entry.photo ?? null) : null;
    },
    async getPayees(owner) {
      return payees.get(owner) ?? [];
    },
    async setPayees(owner, list) {
      payees.set(owner, list);
    },
    async linkOwner(code) {
      const link = links.get(code);
      return link && !link.revoked ? link.uid : null;
    },
    async linkFor(owner) {
      for (const [code, link] of links) if (link.uid === owner && !link.revoked) return code;
      return null;
    },
    async createLink(owner, code) {
      links.set(code, { uid: owner, revoked: false });
    },
    async revokeLinks(owner) {
      for (const link of links.values()) if (link.uid === owner) link.revoked = true;
    },
    async revokeAllLinks() {
      let count = 0;
      for (const link of links.values()) if (!link.revoked) {
        link.revoked = true;
        count += 1;
      }
      return count;
    },
    async getFlag(key) {
      return flags.get(key) ?? null;
    },
    async setFlag(key, value) {
      flags.set(key, value);
    },
  };
}

/* -------------------------------------------------------------------- D1 */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS inbox (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    submitted_by TEXT,
    kind TEXT NOT NULL,
    payee_id TEXT,
    payee_name TEXT NOT NULL,
    amount REAL NOT NULL,
    due_date TEXT NOT NULL,
    method TEXT NOT NULL,
    description TEXT,
    pix_key TEXT,
    boleto_code TEXT,
    photo TEXT,
    imported_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    paid_amount REAL NOT NULL DEFAULT 0,
    paid_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS inbox_pending ON inbox (imported_at)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS links (
    code TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    created_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS links_uid ON links (uid)`,
];

// Coluna nova em banco que já existia: falha se já foi criada, e tudo bem.
const MIGRATIONS = [
  `ALTER TABLE inbox ADD COLUMN owner_uid TEXT`,
  `CREATE INDEX IF NOT EXISTS inbox_owner ON inbox (owner_uid, imported_at)`,
];

// Lançamentos antigos não têm conta marcada: são do dono original ("").
const OWNER_IS = `COALESCE(owner_uid, '') = ?`;
const payeesKey = (owner) => (owner ? `payees:${owner}` : "payees");

const fromRow = (row) => ({
  id: row.id,
  createdAt: row.created_at,
  submittedBy: row.submitted_by ?? "",
  kind: row.kind,
  payeeId: row.payee_id ?? null,
  payeeName: row.payee_name,
  amount: row.amount,
  dueDate: row.due_date,
  method: row.method,
  description: row.description ?? "",
  pixKey: row.pix_key ?? "",
  boletoCode: row.boleto_code ?? "",
  hasPhoto: Boolean(row.has_photo ?? row.photo),
  importedAt: row.imported_at ?? null,
  status: row.status,
  paidAmount: row.paid_amount ?? 0,
  paidAt: row.paid_at ?? null,
});

// Colunas sem a foto: a foto só sai em getPhoto.
const COLUMNS = `id, created_at, submitted_by, kind, payee_id, payee_name, amount, due_date, method,
  description, pix_key, boleto_code, (photo IS NOT NULL) AS has_photo, imported_at, status, paid_amount, paid_at`;

// Criação das tabelas uma vez por instância do Worker (não a cada pedido).
const schemaReady = new WeakMap();

export function createD1Store(db) {
  if (!db) throw new Error("D1 não configurado: falta o binding DB no wrangler.toml");
  const ensure = () => {
    if (!schemaReady.has(db)) {
      const pending = db.batch(SCHEMA.map((sql) => db.prepare(sql))).then(async () => {
        for (const sql of MIGRATIONS) {
          try {
            await db.prepare(sql).run();
          } catch {
            /* já migrado */
          }
        }
      });
      schemaReady.set(db, pending);
      pending.catch(() => schemaReady.delete(db)); // tenta de novo no próximo pedido
    }
    return schemaReady.get(db);
  };

  return {
    async insertEntry(owner, e) {
      await ensure();
      await db
        .prepare(
          `INSERT INTO inbox (id, created_at, submitted_by, kind, payee_id, payee_name, amount, due_date, method,
            description, pix_key, boleto_code, photo, status, paid_amount, owner_uid)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending', 0, ?14)`,
        )
        .bind(e.id, e.createdAt, e.submittedBy, e.kind, e.payeeId, e.payeeName, e.amount, e.dueDate, e.method,
          e.description, e.pixKey, e.boletoCode, e.photo ?? null, owner)
        .run();
    },
    async listForForm(owner, now = new Date()) {
      await ensure();
      const { results } = await db
        .prepare(`SELECT ${COLUMNS} FROM inbox WHERE ${OWNER_IS.replace("?", "?1")} AND (created_at >= ?2 OR status IN ('pending','partial'))
                  ORDER BY due_date, created_at LIMIT 500`)
        .bind(owner, cutoffISO(now))
        .all();
      return results.map(fromRow).map(formView);
    },
    async listPending(owner) {
      await ensure();
      const { results } = await db
        .prepare(`SELECT ${COLUMNS} FROM inbox WHERE ${OWNER_IS.replace("?", "?1")} AND imported_at IS NULL AND status <> 'cancelled'
                  ORDER BY due_date, created_at LIMIT 200`)
        .bind(owner)
        .all();
      return results.map(fromRow).map(ownerView);
    },
    async markImported(owner, ids, at) {
      await ensure();
      if (!ids.length) return;
      await db.batch(
        ids.map((id) =>
          db.prepare(`UPDATE inbox SET imported_at = ?1 WHERE id = ?2 AND imported_at IS NULL AND ${OWNER_IS.replace("?", "?3")}`).bind(at, id, owner),
        ),
      );
    },
    async setStatus(owner, updates) {
      await ensure();
      if (!updates.length) return;
      await db.batch(
        updates.map((u) =>
          db
            .prepare(
              `UPDATE inbox SET status = ?1, paid_amount = ?2, paid_at = ?3, imported_at = COALESCE(imported_at, ?5)
               WHERE id = ?4 AND ${OWNER_IS.replace("?", "?6")}`,
            )
            .bind(u.status, u.paidAmount, u.paidAt, u.id, new Date().toISOString(), owner),
        ),
      );
    },
    async getPhoto(owner, id) {
      await ensure();
      const row = await db.prepare(`SELECT photo FROM inbox WHERE id = ?1 AND ${OWNER_IS.replace("?", "?2")}`).bind(id, owner).first();
      return row?.photo ?? null;
    },
    async getPayees(owner) {
      await ensure();
      const row = await db.prepare(`SELECT v FROM settings WHERE k = ?1`).bind(payeesKey(owner)).first();
      try {
        return row ? JSON.parse(row.v) : [];
      } catch {
        return [];
      }
    },
    async setPayees(owner, list) {
      await ensure();
      await db
        .prepare(`INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v`)
        .bind(payeesKey(owner), JSON.stringify(list))
        .run();
    },
    async linkOwner(code) {
      await ensure();
      const row = await db.prepare(`SELECT uid FROM links WHERE code = ?1 AND revoked = 0`).bind(code).first();
      return row ? row.uid : null;
    },
    async linkFor(owner) {
      await ensure();
      const row = await db.prepare(`SELECT code FROM links WHERE uid = ?1 AND revoked = 0 ORDER BY created_at DESC LIMIT 1`).bind(owner).first();
      return row?.code ?? null;
    },
    async createLink(owner, code) {
      await ensure();
      await db.prepare(`INSERT INTO links (code, uid, created_at) VALUES (?1, ?2, ?3)`).bind(code, owner, new Date().toISOString()).run();
    },
    async revokeLinks(owner) {
      await ensure();
      await db.prepare(`UPDATE links SET revoked = 1 WHERE uid = ?1`).bind(owner).run();
    },
    async revokeAllLinks() {
      await ensure();
      const result = await db.prepare(`UPDATE links SET revoked = 1 WHERE revoked = 0`).run();
      return result?.meta?.changes ?? 0;
    },
    async getFlag(key) {
      await ensure();
      const row = await db.prepare(`SELECT v FROM settings WHERE k = ?1`).bind(`flag:${key}`).first();
      return row?.v ?? null;
    },
    async setFlag(key, value) {
      await ensure();
      await db
        .prepare(`INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v`)
        .bind(`flag:${key}`, String(value))
        .run();
    },
  };
}
