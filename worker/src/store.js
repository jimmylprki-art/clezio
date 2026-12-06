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
  const { photo, ...rest } = entry;
  void photo;
  return rest;
};

const cutoffISO = (now) => new Date(now.getTime() - FORM_WINDOW_DAYS * 86_400_000).toISOString();
const byDue = (a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.createdAt < b.createdAt ? -1 : 1);

export function createMemoryStore() {
  const entries = new Map();
  let payees = [];
  return {
    async insertEntry(entry) {
      entries.set(entry.id, { ...entry });
    },
    /** Formulário: últimos 60 dias + qualquer coisa ainda em aberto. Sem foto nem chave Pix. */
    async listForForm(now = new Date()) {
      const cutoff = cutoffISO(now);
      return [...entries.values()]
        .filter((e) => e.createdAt >= cutoff || OPEN.has(e.status))
        .sort(byDue)
        .map(formView);
    },
    async listPending() {
      return [...entries.values()].filter((e) => !e.importedAt && e.status !== "cancelled").sort(byDue).map(ownerView);
    },
    async markImported(ids, at) {
      for (const id of ids) {
        const entry = entries.get(id);
        if (entry && !entry.importedAt) entry.importedAt = at;
      }
    },
    async setStatus(updates) {
      for (const update of updates) {
        const entry = entries.get(update.id);
        if (!entry) continue;
        entry.status = update.status;
        entry.paidAmount = update.paidAmount;
        entry.paidAt = update.paidAt;
        // O dono já conhece o lançamento: não volta para a caixa de entrada.
        entry.importedAt ??= new Date().toISOString();
      }
    },
    async getPhoto(id) {
      return entries.get(id)?.photo ?? null;
    },
    async getPayees() {
      return payees;
    },
    async setPayees(list) {
      payees = list;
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
];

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
      const pending = db.batch(SCHEMA.map((sql) => db.prepare(sql)));
      schemaReady.set(db, pending);
      pending.catch(() => schemaReady.delete(db)); // tenta de novo no próximo pedido
    }
    return schemaReady.get(db);
  };

  return {
    async insertEntry(e) {
      await ensure();
      await db
        .prepare(
          `INSERT INTO inbox (id, created_at, submitted_by, kind, payee_id, payee_name, amount, due_date, method,
            description, pix_key, boleto_code, photo, status, paid_amount)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending', 0)`,
        )
        .bind(e.id, e.createdAt, e.submittedBy, e.kind, e.payeeId, e.payeeName, e.amount, e.dueDate, e.method,
          e.description, e.pixKey, e.boletoCode, e.photo ?? null)
        .run();
    },
    async listForForm(now = new Date()) {
      await ensure();
      const { results } = await db
        .prepare(`SELECT ${COLUMNS} FROM inbox WHERE created_at >= ?1 OR status IN ('pending','partial')
                  ORDER BY due_date, created_at LIMIT 500`)
        .bind(cutoffISO(now))
        .all();
      return results.map(fromRow).map(formView);
    },
    async listPending() {
      await ensure();
      const { results } = await db
        .prepare(`SELECT ${COLUMNS} FROM inbox WHERE imported_at IS NULL AND status <> 'cancelled' ORDER BY due_date, created_at LIMIT 200`)
        .all();
      return results.map(fromRow).map(ownerView);
    },
    async markImported(ids, at) {
      await ensure();
      if (!ids.length) return;
      await db.batch(
        ids.map((id) => db.prepare(`UPDATE inbox SET imported_at = ?1 WHERE id = ?2 AND imported_at IS NULL`).bind(at, id)),
      );
    },
    async setStatus(updates) {
      await ensure();
      if (!updates.length) return;
      await db.batch(
        updates.map((u) =>
          db
            .prepare(`UPDATE inbox SET status = ?1, paid_amount = ?2, paid_at = ?3, imported_at = COALESCE(imported_at, ?5) WHERE id = ?4`)
            .bind(u.status, u.paidAmount, u.paidAt, u.id, new Date().toISOString()),
        ),
      );
    },
    async getPhoto(id) {
      await ensure();
      const row = await db.prepare(`SELECT photo FROM inbox WHERE id = ?1`).bind(id).first();
      return row?.photo ?? null;
    },
    async getPayees() {
      await ensure();
      const row = await db.prepare(`SELECT v FROM settings WHERE k = 'payees'`).first();
      try {
        return row ? JSON.parse(row.v) : [];
      } catch {
        return [];
      }
    },
    async setPayees(list) {
      await ensure();
      await db
        .prepare(`INSERT INTO settings (k, v) VALUES ('payees', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v`)
        .bind(JSON.stringify(list))
        .run();
    },
  };
}
