/**
 * Rede dos lançamentos externos (Worker `clezio-ia`, rotas /api/*).
 *
 * A chave do dono fica só neste aparelho (localStorage), fora do estado do
 * app — o estado pode ir para a nuvem; a chave não. Status que não puderam
 * ser enviados (sem internet) ficam numa fila e saem na próxima sincronização.
 */

const CONFIG_KEY = "clezio.external.v1";
const QUEUE_KEY = "clezio.external.queue.v1";

function storage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readJSON(key, fallback) {
  try {
    const raw = storage()?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    /* sem espaço ou modo privado: segue sem guardar */
  }
}

const cleanUrl = (url) => String(url ?? "").trim().replace(/\/+$/, "");

/** URL padrão = origem do Worker da IA (VITE_AI_PROXY_URL). */
export function readExternalConfig(defaultUrl = "") {
  const saved = readJSON(CONFIG_KEY, {});
  return { url: cleanUrl(saved.url || defaultUrl), ownerKey: String(saved.ownerKey ?? "").trim() };
}

export function saveExternalConfig({ url, ownerKey }) {
  writeJSON(CONFIG_KEY, { url: cleanUrl(url), ownerKey: String(ownerKey ?? "").trim() });
}

/**
 * `getToken` (login do Clézio) substitui a chave do dono: com ele, qualquer
 * aparelho em que a conta dona entrar já recebe os lançamentos.
 */
export function createExternalClient({ url, ownerKey, getToken }, fetchImpl = (...args) => fetch(...args)) {
  const base = cleanUrl(url);
  const configured = Boolean(base && (ownerKey || getToken));

  async function call(path, { method = "GET", body } = {}) {
    if (!configured) throw new Error("Lançamentos externos não configurados");
    const credential = ownerKey || (await getToken?.());
    if (!credential) throw Object.assign(new Error("Entre na sua conta"), { status: 401 });
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${credential}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(20_000) : undefined,
    });
    if (!res.ok) {
      const error = new Error(`Worker respondeu ${res.status}`);
      error.status = res.status;
      throw error;
    }
    return res.json();
  }

  return {
    configured,
    fetchInbox: async () => (await call("/api/inbox")).entries ?? [],
    /** Caixa completa: lançamentos, cadastros e notas fiscais enviadas pelo link. */
    fetchAll: async () => {
      const data = await call("/api/inbox");
      return { entries: data.entries ?? [], registrations: data.registrations ?? [], invoices: data.invoices ?? [] };
    },
    ack: (ids, { registrationIds = [], invoiceIds = [] } = {}) =>
      call("/api/inbox/ack", { method: "POST", body: { ids, registrationIds, invoiceIds } }),
    publishInvoices: (requests) => call("/api/invoices", { method: "PUT", body: { requests } }),
    getInvoicePhoto: async (id) => (await call(`/api/invoice-photo/${encodeURIComponent(id)}`)).photo,
    publishPayees: (payees) => call("/api/payees", { method: "PUT", body: { payees } }),
    sendStatus: (updates) => call("/api/status", { method: "POST", body: { updates } }),
    getLink: async () => (await call("/api/link")).url,
    rotateLink: async () => (await call("/api/link/rotate", { method: "POST" })).url,
    getPhoto: async (id) => (await call(`/api/photo/${encodeURIComponent(id)}`)).photo,
  };
}

/* ------------------------------------------------------------ fila de status */

/** Junta à fila; vale o último status de cada lançamento. */
export function queueStatus(updates) {
  const queue = readJSON(QUEUE_KEY, {});
  for (const update of updates ?? []) {
    if (update?.id) queue[update.id] = update;
  }
  writeJSON(QUEUE_KEY, queue);
}

export function pendingStatusCount() {
  return Object.keys(readJSON(QUEUE_KEY, {})).length;
}

/**
 * Envia a fila. Só tira da fila o que foi enviado e não mudou durante o
 * envio. Devolve true se a fila ficou vazia (ou já estava).
 */
export async function flushStatusQueue(client) {
  const queue = readJSON(QUEUE_KEY, {});
  const updates = Object.values(queue);
  if (!updates.length) return true;
  if (!client.configured) return false;
  try {
    await client.sendStatus(updates);
  } catch {
    return false;
  }
  const latest = readJSON(QUEUE_KEY, {});
  for (const sent of updates) {
    if (JSON.stringify(latest[sent.id]) === JSON.stringify(sent)) delete latest[sent.id];
  }
  writeJSON(QUEUE_KEY, latest);
  return Object.keys(latest).length === 0;
}
