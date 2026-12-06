/**
 * Alarmes por push (tela desligada, iPhone pela Tela de Início e Android pelo
 * navegador). O app manda a lista de alarmes; o cron do Worker envia na hora.
 *
 * Rotas (site do Clézio, com o token de login do Firebase):
 *   GET  /api/push/key          chave pública VAPID (sem login)
 *   POST /api/push/subscribe    { subscription }   inscreve este aparelho
 *   POST /api/push/unsubscribe  { endpoint }       desinscreve
 *   POST /api/push/schedule     { alarms: [...] }  troca os alarmes futuros da conta
 *   POST /api/push/test                            push de teste agora
 */
import { parseVapidKey, sendPush, vapidPublicKey } from "./webpush.js";

const MAX_ALARMS = 64;
const MAX_AHEAD_MS = 62 * 86_400_000;
const SUBJECT = "mailto:clezio@users.noreply.github.com";

// Só serviços de push conhecidos: o Worker nunca faz pedido para endereço qualquer.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^(.+\.)?push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /^(.+\.)?notify\.windows\.com$/,
];

export function validSubscription(raw) {
  const endpoint = String(raw?.endpoint ?? "");
  const p256dh = String(raw?.keys?.p256dh ?? raw?.p256dh ?? "");
  const auth = String(raw?.keys?.auth ?? raw?.auth ?? "");
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !PUSH_HOSTS.some((re) => re.test(url.hostname)) || endpoint.length > 1000) return null;
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

export function sanitizeAlarms(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .filter((a) => a && Number.isFinite(Number(a.at)) && a.title)
    .map((a) => ({
      id: String(a.id ?? "").slice(0, 60),
      at: Math.round(Number(a.at)),
      title: String(a.title).slice(0, 120),
      body: String(a.body ?? "").slice(0, 200),
    }))
    .filter((a) => a.id && a.at > now - 60_000 && a.at < now + MAX_AHEAD_MS && !seen.has(a.id) && seen.add(a.id))
    .slice(0, MAX_ALARMS);
}

const reply = (body, status, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

/**
 * Trata /api/push/*. `siteOrigin(origin)` devolve a origem se for o site do
 * Clézio; `verify(token)` devolve o uid do login ou null.
 */
export async function handlePush(request, env, store, { siteOrigin, verify }) {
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

  let jwk;
  try {
    jwk = parseVapidKey(env.VAPID_PRIVATE_JWK);
  } catch {
    return reply({ error: "push_not_configured" }, 503, headers);
  }

  if (path === "/api/push/key" && request.method === "GET") {
    return reply({ key: vapidPublicKey(jwk) }, 200, headers);
  }
  if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405, headers);

  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const uid = await verify(token);
  if (!uid) return reply({ error: "unauthorized" }, 401, headers);
  const body = await request.json().catch(() => ({}));

  if (path === "/api/push/subscribe") {
    const sub = validSubscription(body.subscription);
    if (!sub) return reply({ error: "invalid_subscription" }, 400, headers);
    await store.addSub(uid, sub);
    return reply({ ok: true }, 200, headers);
  }
  if (path === "/api/push/unsubscribe") {
    if (body.endpoint) await store.removeSub(String(body.endpoint).slice(0, 1000), uid);
    return reply({ ok: true }, 200, headers);
  }
  if (path === "/api/push/schedule") {
    const alarms = sanitizeAlarms(body.alarms);
    await store.replaceAlarms(uid, alarms);
    return reply({ ok: true, count: alarms.length }, 200, headers);
  }
  if (path === "/api/push/test") {
    const subs = await store.subsFor(uid);
    let sent = 0;
    for (const sub of subs) {
      const result = await sendPush(sub, { title: "Clézio", body: "Alarmes ligados neste aparelho. ✓", tag: "clezio-test" }, { jwk, subject: SUBJECT });
      if (result.gone) await store.removeSub(sub.endpoint);
      if (result.ok) sent += 1;
    }
    return reply({ ok: sent > 0, sent, devices: subs.length }, 200, headers);
  }
  return reply({ error: "not_found" }, 404, headers);
}

/** Cron (a cada minuto): envia os alarmes que chegaram na hora. */
export async function runDuePush(env, store, now = Date.now(), fetchImpl = fetch) {
  let jwk;
  try {
    jwk = parseVapidKey(env.VAPID_PRIVATE_JWK);
  } catch {
    return { sent: 0, skipped: "push_not_configured" };
  }
  const due = await store.dueAlarms(now);
  const done = [];
  let sent = 0;
  const subsByUid = new Map();
  for (const alarm of due) {
    if (!subsByUid.has(alarm.uid)) subsByUid.set(alarm.uid, await store.subsFor(alarm.uid));
    for (const sub of subsByUid.get(alarm.uid)) {
      try {
        const result = await sendPush(
          sub,
          { title: alarm.title, body: alarm.body, tag: `clezio-${alarm.id}` },
          { jwk, subject: SUBJECT, fetchImpl },
        );
        if (result.gone) await store.removeSub(sub.endpoint);
        if (result.ok) sent += 1;
      } catch {
        /* um aparelho com problema não segura os outros */
      }
    }
    done.push({ uid: alarm.uid, id: alarm.id });
  }
  await store.markSent(done);
  if (new Date(now).getUTCMinutes() === 0) await store.cleanup(now);
  return { sent, alarms: done.length };
}
