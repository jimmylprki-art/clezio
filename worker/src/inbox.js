/**
 * Lançamentos externos: formulário por link (funcionário) + caixa de entrada (dono).
 *
 * Cada conta do Clézio tem o seu link e a sua caixa. O dono original (chave
 * OWNER_KEY, link SUBMIT_CODE ou conta em OWNER_UIDS) é a conta "".
 *
 * Funcionário — `?c=CÓDIGO_DO_LINK`, mesma origem do Worker:
 *   GET  /lancar            página do formulário
 *   GET  /api/payees        lista de quem recebe (sem chave Pix de funcionário)
 *   GET  /api/entries       lançamentos do link com status (sem foto nem chave Pix)
 *   POST /api/inbox         novo lançamento
 *   POST /api/register      cadastro de quem recebe (chave Pix, telefone, CPF/CNPJ)
 *   GET  /api/invoices      notas fiscais pendentes (Pix pago sem NF)
 *   POST /api/invoices/attach  anexa a NF de um pagamento pendente
 * Dono — `Authorization: Bearer OWNER_KEY` ou o token de login de uma conta
 * listada em OWNER_UIDS, só a partir do site do Clézio:
 *   GET  /api/inbox  ·  POST /api/inbox/ack  ·  PUT /api/payees
 *   POST /api/status ·  GET /api/photo/:id   ·  GET /api/link
 *   PUT  /api/invoices (pedidos de NF) · GET /api/invoice-photo/:id
 */
import { parseMoney } from "../../src/lib/format.js";
import { formPage, errorPage } from "./form.js";

export const KINDS = ["supplier", "employee", "freelancer"];
export const METHODS = ["pix", "boleto", "dinheiro", "transferencia"];
const STATUSES = ["pending", "partial", "paid", "cancelled"];
const MAX_PHOTO = 550_000;

const text = (value, max) => String(value ?? "").trim().slice(0, max);

/** "2026-02-30" não existe: confere ida e volta em vez de confiar no Date.parse. */
function isRealDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const STAMP = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;

/** Comparação em tempo constante: não revela quantos caracteres batem. */
export function safeEqual(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  if (!x || !y) return false;
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

const reply = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

const html = (body, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      // Página só roda o próprio script e fala com o próprio Worker.
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });

function uid() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return `ext-${Date.now().toString(36)}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Valida o lançamento do formulário. Devolve {entry} ou {error, field, status}. */
export function validateEntry(body, payees, now = new Date()) {
  const kind = body?.kind;
  if (!KINDS.includes(kind)) return { error: "invalid", field: "kind" };

  let payeeId = body.payeeId ? text(body.payeeId, 80) : null;
  let payeeName = text(body.payeeName, 80);
  const listed = payeeId ? payees.find((p) => p.id === payeeId) : null;

  if (kind !== "supplier") {
    // Funcionário/freelancer: só quem o dono cadastrou.
    if (!listed || listed.kind !== kind) return { error: "unknown_payee", field: "payeeId" };
    payeeName = listed.name;
  } else if (listed) {
    payeeName = listed.name;
  } else {
    payeeId = null;
  }
  if (!payeeName) return { error: "invalid", field: "payeeName" };

  const amount = parseMoney(String(body.amount ?? ""));
  if (!(amount > 0) || amount > 10_000_000) return { error: "invalid", field: "amount" };

  const dueDate = String(body.dueDate ?? "");
  if (!isRealDate(dueDate)) return { error: "invalid", field: "dueDate" };

  const method = body.method;
  if (!METHODS.includes(method)) return { error: "invalid", field: "method" };

  const photo = body.photo ? String(body.photo) : null;
  if (photo && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]/.test(photo)) return { error: "invalid", field: "photo" };
  if (photo && photo.length > MAX_PHOTO) return { error: "photo_too_large", field: "photo", status: 413 };

  return {
    entry: {
      id: uid(),
      createdAt: now.toISOString(),
      submittedBy: text(body.submittedBy, 60),
      kind,
      payeeId,
      payeeName,
      amount: Math.round(amount * 100) / 100,
      dueDate,
      method,
      description: text(body.description, 200),
      // Chave Pix pelo link só para fornecedor: a de funcionário/freelancer vem do
      // cadastro do dono, para ninguém trocar a chave de quem vai receber.
      pixKey: method === "pix" && kind === "supplier" ? text(body.pixKey, 120) : "",
      boletoCode: method === "boleto" ? text(body.boletoCode, 120).replace(/[^\d .]/g, "") : "",
      photo,
      hasPhoto: Boolean(photo),
      importedAt: null,
      status: "pending",
      paidAmount: 0,
      paidAt: null,
    },
  };
}

/** Lista pública de quem recebe: nunca leva a chave Pix de funcionário/freelancer. */
export function publicPayees(payees) {
  return payees.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    preferredMethod: p.preferredMethod ?? null,
    ...(p.kind === "supplier" && p.pixKey ? { pixKey: p.pixKey } : {}),
  }));
}

/**
 * Cadastro enviado pelo link: pessoa nova ou dados (chave Pix, telefone,
 * CPF/CNPJ) de alguém já cadastrado. No app, chave Pix diferente da que já
 * existe só vale depois que o dono aceita.
 */
export function validateRegistration(body, payees, now = new Date()) {
  const kind = body?.kind;
  if (!KINDS.includes(kind)) return { error: "invalid", field: "kind" };
  let payeeId = body.payeeId ? text(body.payeeId, 80) : null;
  const listed = payeeId ? payees.find((p) => p.id === payeeId && p.kind === kind) : null;
  if (payeeId && !listed) return { error: "unknown_payee", field: "payeeId" };
  const name = listed ? listed.name : text(body.name, 80);
  if (!name) return { error: "invalid", field: "name" };
  const pixKey = text(body.pixKey, 120);
  const phone = text(body.phone, 30).replace(/[^\d+()\s-]/g, "");
  const document = text(body.document, 20).replace(/[^\d./-]/g, "");
  if (listed && !pixKey && !phone && !document) return { error: "invalid", field: "pixKey" };
  if (!listed) payeeId = null;
  return {
    registration: {
      id: uid().replace(/^ext-/, "reg-"),
      createdAt: now.toISOString(),
      submittedBy: text(body.submittedBy, 60),
      kind,
      payeeId,
      name,
      pixKey,
      phone,
      document,
      notes: text(body.notes, 200),
    },
  };
}

/** Pedidos de nota fiscal publicados pelo dono (o id é o do pagamento no app). */
function sanitizeInvoiceRequests(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 200)
    .filter((r) => r && typeof r.id === "string" && r.id && r.payeeName)
    .map((r) => ({
      id: r.id.slice(0, 80),
      payeeId: r.payeeId ? text(r.payeeId, 80) : null,
      payeeName: text(r.payeeName, 80),
      amount: Math.max(0, Math.round((Number(r.amount) || 0) * 100) / 100),
      paidAt: /^\d{4}-\d{2}-\d{2}$/.test(String(r.paidAt ?? "")) ? String(r.paidAt) : null,
      description: text(r.description, 120),
    }));
}

const MAX_INVOICE = 700_000;
const INVOICE_FILE = /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/]/;

function sanitizePayees(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 500)
    .filter((p) => p && p.id && p.name && KINDS.includes(p.kind))
    .map((p) => ({
      id: text(p.id, 80),
      name: text(p.name, 80),
      kind: p.kind,
      preferredMethod: METHODS.includes(p.preferredMethod) ? p.preferredMethod : null,
      pixKey: p.kind === "supplier" ? text(p.pixKey, 120) : "",
    }));
}

function sanitizeStatus(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 500)
    .filter((u) => u && typeof u.id === "string" && STATUSES.includes(u.status))
    .map((u) => ({
      id: u.id.slice(0, 80),
      status: u.status,
      paidAmount: Math.max(0, Math.round((Number(u.paidAmount) || 0) * 100) / 100),
      paidAt: u.paidAt && STAMP.test(String(u.paidAt)) ? String(u.paidAt) : null,
    }));
}

/**
 * Trata as rotas de lançamentos. Devolve null quando a rota não é daqui
 * (a IA continua na raiz). `siteOrigin(origin)` devolve a origem se for o
 * site do Clézio (ou localhost), senão null.
 */
/** Código novo de link: 24 bytes aleatórios (impossível de adivinhar). */
export function newLinkCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** De quem é este link? "" = dono original; uid = outra conta; null = link inválido. */
async function linkTenant(code, env, store) {
  if (!code) return null;
  if (safeEqual(code, env.SUBMIT_CODE) && (await store.getFlag("legacy_link_revoked")) !== "1") return "";
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null;
  return store.linkOwner(code);
}

export async function handleInbox(request, env, store, { siteOrigin, verifyUser = async () => null }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/lancar" && !path.startsWith("/api/")) return null;

  const selfOrigin = url.origin;
  const owners = String(env.OWNER_UIDS || "").split(",").map((id) => id.trim()).filter(Boolean);

  /* ---------------- página do formulário ---------------- */
  if (path === "/lancar") {
    if (request.method !== "GET") return reply({ error: "method_not_allowed" }, 405);
    return (await linkTenant(url.searchParams.get("c"), env, store)) !== null ? html(formPage()) : html(errorPage(), 403);
  }

  /* ---------------- rotas do dono ---------------- */
  // Tudo que não é o formulário é do dono — inclusive o preflight (OPTIONS) do site.
  const ownerRoutes = (path === "/api/inbox" && request.method !== "POST") || request.method === "OPTIONS";
  const isOwner =
    ownerRoutes || path === "/api/inbox/ack" || path === "/api/status" || path === "/api/link" || path === "/api/link/rotate" ||
    path.startsWith("/api/photo/") || path === "/api/admin/links/revoke-all" || (path === "/api/payees" && request.method === "PUT") ||
    (path === "/api/invoices" && request.method === "PUT") || path.startsWith("/api/invoice-photo/");

  if (isOwner) {
    const origin = request.headers.get("Origin");
    const cors = siteOrigin(origin);
    if (request.method === "OPTIONS") {
      return cors
        ? new Response(null, {
            status: 204,
            headers: {
              "Access-Control-Allow-Origin": cors,
              "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
              "Access-Control-Allow-Headers": "Content-Type, Authorization",
              "Access-Control-Max-Age": "86400",
              Vary: "Origin",
            },
          })
        : reply({ error: "origin_not_allowed" }, 403);
    }
    if (!cors && origin && origin !== selfOrigin) return reply({ error: "origin_not_allowed" }, 403);
    const headers = cors ? { "Access-Control-Allow-Origin": cors, Vary: "Origin" } : {};
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    // Quem é: a chave antiga (dono original) ou o login do Clézio (cada conta, a sua caixa).
    let tenant = null;
    if (safeEqual(token, env.OWNER_KEY)) tenant = "";
    else if (token.split(".").length === 3) {
      const uid = await verifyUser(token);
      if (uid) tenant = owners.includes(uid) ? "" : uid;
    }
    if (tenant === null) return reply({ error: "unauthorized" }, 401, headers);

    if (path === "/api/inbox" && request.method === "GET") {
      return reply(
        {
          entries: await store.listPending(tenant),
          registrations: await store.listRegistrations(tenant),
          invoices: await store.listSentInvoices(tenant),
        },
        200,
        headers,
      );
    }
    if (path === "/api/inbox/ack" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const list = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === "string").slice(0, 500) : []);
      const ids = list(body.ids);
      const registrationIds = list(body.registrationIds);
      const invoiceIds = list(body.invoiceIds);
      const at = new Date().toISOString();
      await store.markImported(tenant, ids, at);
      await store.markRegistrationsImported(tenant, registrationIds, at);
      await store.markInvoicesImported(tenant, invoiceIds, at);
      return reply({ ok: true, count: ids.length + registrationIds.length + invoiceIds.length }, 200, headers);
    }
    if (path === "/api/invoices" && request.method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const requests = sanitizeInvoiceRequests(body.requests);
      await store.setInvoiceRequests(tenant, requests, new Date());
      return reply({ ok: true, count: requests.length }, 200, headers);
    }
    if (path.startsWith("/api/invoice-photo/") && request.method === "GET") {
      let id = "";
      try {
        id = decodeURIComponent(path.slice("/api/invoice-photo/".length));
      } catch {
        return reply({ error: "not_found" }, 404, headers);
      }
      const photo = await store.getInvoicePhoto(tenant, id);
      return photo ? reply({ photo }, 200, headers) : reply({ error: "not_found" }, 404, headers);
    }
    if (path === "/api/payees" && request.method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const payees = sanitizePayees(body.payees);
      await store.setPayees(tenant, payees);
      return reply({ ok: true, count: payees.length }, 200, headers);
    }
    if (path === "/api/status" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const updates = sanitizeStatus(body.updates);
      await store.setStatus(tenant, updates);
      return reply({ ok: true, count: updates.length }, 200, headers);
    }
    if (path.startsWith("/api/photo/") && request.method === "GET") {
      let id = "";
      try {
        id = decodeURIComponent(path.slice("/api/photo/".length));
      } catch {
        return reply({ error: "not_found" }, 404, headers);
      }
      const photo = await store.getPhoto(tenant, id);
      return photo ? reply({ photo }, 200, headers) : reply({ error: "not_found" }, 404, headers);
    }
    if (path === "/api/link" && request.method === "GET") {
      let code = await store.linkFor(tenant);
      // Dono original: continua com o link de sempre enquanto ele não for trocado.
      if (!code && tenant === "" && env.SUBMIT_CODE && (await store.getFlag("legacy_link_revoked")) !== "1") code = env.SUBMIT_CODE;
      if (!code) {
        code = newLinkCode();
        await store.createLink(tenant, code);
      }
      return reply({ url: `${selfOrigin}/lancar?c=${encodeURIComponent(code)}` }, 200, headers);
    }
    if (path === "/api/admin/links/revoke-all" && request.method === "POST") {
      // Só o dono original (OWNER_KEY / OWNER_UIDS): desliga o link de TODAS as contas.
      // Cada conta ganha um link novo na próxima vez que pedir "Link do funcionário".
      if (tenant !== "") return reply({ error: "forbidden" }, 403, headers);
      const revoked = await store.revokeAllLinks();
      await store.setFlag("legacy_link_revoked", "1");
      return reply({ ok: true, revoked }, 200, headers);
    }
    if (path === "/api/link/rotate" && request.method === "POST") {
      // Link vazou: o antigo para de funcionar na hora e sai um novo.
      await store.revokeLinks(tenant);
      if (tenant === "") await store.setFlag("legacy_link_revoked", "1");
      const code = newLinkCode();
      await store.createLink(tenant, code);
      return reply({ url: `${selfOrigin}/lancar?c=${encodeURIComponent(code)}` }, 200, headers);
    }
    return reply({ error: "not_found" }, 404, headers);
  }

  /* ---------------- rotas do formulário ---------------- */
  const formTenant = await linkTenant(url.searchParams.get("c"), env, store);
  if (formTenant === null) return reply({ error: "forbidden" }, 403);

  if (path === "/api/payees" && request.method === "GET") {
    return reply({ payees: publicPayees(await store.getPayees(formTenant)) }, 200);
  }
  if (path === "/api/entries" && request.method === "GET") {
    return reply({ entries: await store.listForForm(formTenant, new Date()) }, 200);
  }
  if (path === "/api/inbox" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    if (!body) return reply({ error: "invalid_json" }, 400);
    const result = validateEntry(body, await store.getPayees(formTenant), new Date());
    if (result.error) return reply({ error: result.error, field: result.field }, result.status ?? 400);
    await store.insertEntry(formTenant, result.entry);
    const { photo, pixKey, boletoCode, importedAt, ...shown } = result.entry;
    void photo;
    void pixKey;
    void boletoCode;
    void importedAt;
    return reply({ entry: shown }, 201);
  }
  if (path === "/api/register" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    if (!body) return reply({ error: "invalid_json" }, 400);
    const result = validateRegistration(body, await store.getPayees(formTenant), new Date());
    if (result.error) return reply({ error: result.error, field: result.field }, 400);
    await store.insertRegistration(formTenant, result.registration);
    return reply({ registration: { id: result.registration.id, name: result.registration.name, kind: result.registration.kind } }, 201);
  }
  if (path === "/api/invoices" && request.method === "GET") {
    return reply({ invoices: await store.listInvoicesForForm(formTenant, new Date()) }, 200);
  }
  if (path === "/api/invoices/attach" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    if (!body) return reply({ error: "invalid_json" }, 400);
    const id = text(body.id, 80);
    const photo = String(body.photo ?? "");
    if (!id) return reply({ error: "invalid", field: "id" }, 400);
    if (!INVOICE_FILE.test(photo)) return reply({ error: "invalid", field: "photo" }, 400);
    if (photo.length > MAX_INVOICE) return reply({ error: "photo_too_large", field: "photo" }, 413);
    const ok = await store.attachInvoice(formTenant, id, photo, text(body.submittedBy, 60), new Date());
    return ok ? reply({ ok: true }, 200) : reply({ error: "not_pending" }, 409);
  }
  return reply({ error: "not_found" }, 404);
}
