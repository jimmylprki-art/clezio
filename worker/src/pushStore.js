/**
 * Inscrições de push e alarmes agendados, por conta (uid do Firebase).
 * Produção: D1 (o mesmo banco dos lançamentos). Testes: memória.
 */

const STALE_MS = 6 * 3600_000; // alarme atrasado mais que isso não é mais enviado
const KEEP_SENT_MS = 7 * 86_400_000;

export function createMemoryPushStore() {
  const subs = new Map(); // endpoint → { uid, endpoint, p256dh, auth }
  const alarms = new Map(); // `${uid}|${id}` → { uid, id, at, title, body, sent }
  const receipts = new Map();
  return {
    async addSub(uid, sub) {
      subs.set(sub.endpoint, { uid, ...sub });
    },
    async removeSub(endpoint, uid) {
      const sub = subs.get(endpoint);
      if (sub && (!uid || sub.uid === uid)) subs.delete(endpoint);
    },
    async subsFor(uid) {
      return [...subs.values()].filter((s) => s.uid === uid);
    },
    async replaceAlarms(uid, list) {
      for (const [key, alarm] of alarms) if (alarm.uid === uid && !alarm.sent) alarms.delete(key);
      for (const alarm of list) alarms.set(`${uid}|${alarm.id}`, { uid, ...alarm, sent: 0 });
    },
    async dueAlarms(now) {
      return [...alarms.values()].filter((a) => !a.sent && a.at <= now && a.at > now - STALE_MS).sort((a, b) => a.at - b.at);
    },
    async markSent(list) {
      for (const { uid, id } of list) {
        const alarm = alarms.get(`${uid}|${id}`);
        if (alarm) alarm.sent = 1;
      }
    },
    async cleanup(now) {
      for (const [key, alarm] of alarms) if (alarm.at < now - KEEP_SENT_MS) alarms.delete(key);
    },
    async putReceipt(uid, id, photo, meta = null) {
      receipts.set(`${uid}|${id}`, { photo, meta, createdAt: new Date().toISOString() });
    },
    async getReceipt(uid, id) {
      return receipts.get(`${uid}|${id}`)?.photo ?? null;
    },
    async listReceipts(uid) {
      return [...receipts]
        .filter(([key]) => key.startsWith(`${uid}|`))
        .map(([key, value]) => ({ id: key.slice(uid.length + 1), createdAt: value.createdAt, meta: value.meta }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    _alarms: alarms,
  };
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS push_subs_uid ON push_subs (uid)`,
  `CREATE TABLE IF NOT EXISTS push_alarms (
    uid TEXT NOT NULL,
    id TEXT NOT NULL,
    at INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS push_alarms_due ON push_alarms (sent, at)`,
  `CREATE TABLE IF NOT EXISTS receipts (
    uid TEXT NOT NULL,
    id TEXT NOT NULL,
    photo TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (uid, id)
  )`,
];

const schemaReady = new WeakMap();

export function createD1PushStore(db) {
  if (!db) throw new Error("D1 não configurado: falta o binding DB no wrangler.toml");
  const ensure = () => {
    if (!schemaReady.has(db)) {
      const pending = db.batch(SCHEMA.map((sql) => db.prepare(sql))).then(async () => {
        // Descrição curta de cada comprovante (quem, quanto, quando) para a lista.
        try {
          await db.prepare(`ALTER TABLE receipts ADD COLUMN meta TEXT`).run();
        } catch {
          /* a coluna já existe */
        }
      });
      schemaReady.set(db, pending);
      pending.catch(() => schemaReady.delete(db));
    }
    return schemaReady.get(db);
  };

  return {
    async addSub(uid, sub) {
      await ensure();
      await db
        .prepare(
          `INSERT INTO push_subs (endpoint, uid, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(endpoint) DO UPDATE SET uid = excluded.uid, p256dh = excluded.p256dh, auth = excluded.auth`,
        )
        .bind(sub.endpoint, uid, sub.p256dh, sub.auth, new Date().toISOString())
        .run();
    },
    async removeSub(endpoint, uid) {
      await ensure();
      if (uid) await db.prepare(`DELETE FROM push_subs WHERE endpoint = ?1 AND uid = ?2`).bind(endpoint, uid).run();
      else await db.prepare(`DELETE FROM push_subs WHERE endpoint = ?1`).bind(endpoint).run();
    },
    async subsFor(uid) {
      await ensure();
      const { results } = await db.prepare(`SELECT endpoint, uid, p256dh, auth FROM push_subs WHERE uid = ?1 LIMIT 20`).bind(uid).all();
      return results;
    },
    async replaceAlarms(uid, list) {
      await ensure();
      await db.batch([
        db.prepare(`DELETE FROM push_alarms WHERE uid = ?1 AND sent = 0`).bind(uid),
        ...list.map((a) =>
          db
            .prepare(
              `INSERT INTO push_alarms (uid, id, at, title, body, sent) VALUES (?1, ?2, ?3, ?4, ?5, 0)
               ON CONFLICT(uid, id) DO UPDATE SET at = excluded.at, title = excluded.title, body = excluded.body, sent = 0`,
            )
            .bind(uid, a.id, a.at, a.title, a.body),
        ),
      ]);
    },
    async dueAlarms(now) {
      await ensure();
      const { results } = await db
        .prepare(`SELECT uid, id, at, title, body FROM push_alarms WHERE sent = 0 AND at <= ?1 AND at > ?2 ORDER BY at LIMIT 200`)
        .bind(now, now - STALE_MS)
        .all();
      return results;
    },
    async markSent(list) {
      await ensure();
      if (!list.length) return;
      await db.batch(list.map(({ uid, id }) => db.prepare(`UPDATE push_alarms SET sent = 1 WHERE uid = ?1 AND id = ?2`).bind(uid, id)));
    },
    async cleanup(now) {
      await ensure();
      await db.prepare(`DELETE FROM push_alarms WHERE at < ?1`).bind(now - KEEP_SENT_MS).run();
    },
    async putReceipt(uid, id, photo, meta = null) {
      await ensure();
      await db
        .prepare(`INSERT INTO receipts (uid, id, photo, created_at, meta) VALUES (?1, ?2, ?3, ?4, ?5)`)
        .bind(uid, id, photo, new Date().toISOString(), meta ? JSON.stringify(meta) : null)
        .run();
    },
    async listReceipts(uid) {
      await ensure();
      const { results } = await db
        .prepare(`SELECT id, created_at, meta FROM receipts WHERE uid = ?1 ORDER BY created_at DESC LIMIT 3000`)
        .bind(uid)
        .all();
      return results.map((row) => {
        let meta = null;
        try {
          meta = row.meta ? JSON.parse(row.meta) : null;
        } catch {
          meta = null;
        }
        return { id: row.id, createdAt: row.created_at, meta };
      });
    },
    async getReceipt(uid, id) {
      await ensure();
      const row = await db.prepare(`SELECT photo FROM receipts WHERE uid = ?1 AND id = ?2`).bind(uid, id).first();
      return row?.photo ?? null;
    },
  };
}
