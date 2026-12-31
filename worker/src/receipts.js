/**
 * Comprovantes de pagamento (foto), por conta. A foto fica aqui e não na
 * nuvem do app: o documento da conta no Firestore tem limite de 1 MB.
 *
 *   POST /api/receipts        { photo, meta? } → { id }   (login)
 *   GET  /api/receipts                          → { items: [{ id, createdAt, meta }] } (login, só da própria conta)
 *   GET  /api/receipts/:id                      → { photo }  (login, só da própria conta)
 */
const MAX_PHOTO = 1_200_000; // data URL; o app comprime para bem menos que isso

/** Só os campos esperados, curtos: quem, quanto, quando, categoria, tipo. */
export function cleanMeta(meta) {
  if (!meta || typeof meta !== "object") return null;
  const text = (value, max) => (value === undefined || value === null ? undefined : String(value).slice(0, max));
  const out = {
    kind: meta.kind === "photo" || meta.kind === "invoice" ? meta.kind : "payment",
    direction: meta.direction === "receive" ? "receive" : "pay",
    creditor: text(meta.creditor, 80),
    category: text(meta.category, 40),
    paidWith: text(meta.paidWith, 40),
    date: /^\d{4}-\d{2}-\d{2}/.test(String(meta.date ?? "")) ? String(meta.date).slice(0, 10) : undefined,
    amount: Number.isFinite(Number(meta.amount)) ? Math.round(Number(meta.amount) * 100) / 100 : undefined,
    billId: text(meta.billId, 60),
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

const reply = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

export function newReceiptId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `rcp-${Date.now().toString(36)}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function handleReceipts(request, env, store, { siteOrigin, verify }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const cors = siteOrigin(request.headers.get("Origin"));
  const headers = cors ? { "Access-Control-Allow-Origin": cors, Vary: "Origin" } : {};
  if (request.method === "OPTIONS") {
    return cors
      ? new Response(null, {
          status: 204,
          headers: {
            ...headers,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
            "Access-Control-Max-Age": "86400",
          },
        })
      : reply({ error: "origin_not_allowed" }, 403);
  }
  if (!cors) return reply({ error: "origin_not_allowed" }, 403);

  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const uid = await verify(token);
  if (!uid) return reply({ error: "unauthorized" }, 401, headers);

  if (path === "/api/receipts" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const photo = String(body.photo ?? "");
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]/.test(photo)) return reply({ error: "invalid_photo" }, 400, headers);
    if (photo.length > MAX_PHOTO) return reply({ error: "photo_too_large" }, 413, headers);
    const id = newReceiptId();
    await store.putReceipt(uid, id, photo, cleanMeta(body.meta));
    return reply({ id }, 201, headers);
  }
  if (path === "/api/receipts" && request.method === "GET") {
    return reply({ items: await store.listReceipts(uid) }, 200, headers);
  }
  const match = /^\/api\/receipts\/([A-Za-z0-9-]{8,80})$/.exec(path);
  if (match && request.method === "GET") {
    const photo = await store.getReceipt(uid, match[1]);
    return photo ? reply({ photo }, 200, headers) : reply({ error: "not_found" }, 404, headers);
  }
  return reply({ error: "not_found" }, 404, headers);
}
