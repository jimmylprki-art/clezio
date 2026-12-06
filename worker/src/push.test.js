import { describe, expect, it, vi } from "vitest";
import worker from "./index.js";
import { runDuePush, sanitizeAlarms, validSubscription } from "./push.js";
import { createMemoryPushStore } from "./pushStore.js";
import { b64urlToBytes, bytesToB64url, encryptPayload, vapidAuthorization, vapidPublicKey } from "./webpush.js";

const enc = new TextEncoder();
const ORIGIN = "https://jimmylprki-art.github.io";

async function vapidJwk() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { kty, crv, x, y, d };
}

/** Lado do navegador: chaves da inscrição e decifra o que o servidor mandou. */
async function browserSide() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const p256dh = bytesToB64url(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = bytesToB64url(crypto.getRandomValues(new Uint8Array(16)));
  const hkdf = async (salt, ikm, info, bits) => {
    const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits));
  };
  const decrypt = async (body) => {
    const salt = body.slice(0, 16);
    const idlen = body[20];
    const asPublic = body.slice(21, 21 + idlen);
    const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, pair.privateKey, 256));
    const uaPublic = b64urlToBytes(p256dh);
    const info = new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
    const ikm = await hkdf(b64urlToBytes(auth), shared, info, 256);
    const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
    const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 96);
    const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, body.slice(21 + idlen)));
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  };
  return { p256dh, auth, decrypt };
}

describe("webpush", () => {
  it("cifra (aes128gcm) de um jeito que o navegador consegue abrir", async () => {
    const ua = await browserSide();
    const body = await encryptPayload(JSON.stringify({ title: "Boleto: Celesc" }), ua.p256dh, ua.auth);
    expect(JSON.parse(await ua.decrypt(body))).toEqual({ title: "Boleto: Celesc" });
  });

  it("VAPID: JWT ES256 assinado, público do serviço de push e chave pública junto", async () => {
    const jwk = await vapidJwk();
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", jwk, "mailto:x@y.z", 1_800_000_000_000);
    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(k).toBe(vapidPublicKey(jwk));
    const [h, p, s] = t.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64urlToBytes(p)))).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:x@y.z" });
    const pub = await crypto.subtle.importKey("raw", b64urlToBytes(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, b64urlToBytes(s), enc.encode(`${h}.${p}`))).toBe(true);
  });
});

describe("push · validação", () => {
  it("só aceita serviços de push conhecidos", async () => {
    const ua = await browserSide();
    const keys = { p256dh: ua.p256dh, auth: ua.auth };
    expect(validSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys })).toBeTruthy();
    expect(validSubscription({ endpoint: "https://web.push.apple.com/abc", keys })).toBeTruthy();
    expect(validSubscription({ endpoint: "https://evil.example.com/x", keys })).toBeNull();
    expect(validSubscription({ endpoint: "http://fcm.googleapis.com/x", keys })).toBeNull();
    expect(validSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "x", auth: "y" } })).toBeNull();
  });

  it("alarmes: futuro até ~2 meses, sem repetidos, no máximo 64", () => {
    const now = 1_800_000_000_000;
    const list = [
      { id: "a", at: now + 1000, title: "A" },
      { id: "a", at: now + 2000, title: "dup" },
      { id: "b", at: now - 3_600_000, title: "passado" },
      { id: "c", at: now + 90 * 86_400_000, title: "longe" },
      ...Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, at: now + 5000 + i, title: "X" })),
    ];
    const out = sanitizeAlarms(list, now);
    expect(out[0]).toEqual({ id: "a", at: now + 1000, title: "A", body: "" });
    expect(out.find((a) => a.id === "b" || a.id === "c")).toBeUndefined();
    expect(out.length).toBe(64);
  });
});

describe("push · envio no horário (cron)", () => {
  it("envia o que venceu, marca como enviado, apaga inscrição morta e ignora atrasado demais", async () => {
    const jwk = await vapidJwk();
    const ua = await browserSide();
    const store = createMemoryPushStore();
    await store.addSub("u1", { endpoint: "https://fcm.googleapis.com/fcm/send/ok", p256dh: ua.p256dh, auth: ua.auth });
    await store.addSub("u1", { endpoint: "https://fcm.googleapis.com/fcm/send/gone", p256dh: ua.p256dh, auth: ua.auth });
    const now = 1_800_000_000_000;
    await store.replaceAlarms("u1", [
      { id: "now", at: now - 1000, title: "Boleto: Celesc", body: "R$ 10" },
      { id: "later", at: now + 60_000, title: "Depois", body: "" },
      { id: "stale", at: now - 7 * 3600_000, title: "Velho", body: "" },
    ]);
    const bodies = [];
    const fetchImpl = vi.fn(async (url, init) => {
      bodies.push(await ua.decrypt(new Uint8Array(init.body)));
      expect(init.headers["Content-Encoding"]).toBe("aes128gcm");
      return new Response(null, { status: url.endsWith("gone") ? 410 : 201 });
    });
    const result = await runDuePush({ VAPID_PRIVATE_JWK: JSON.stringify(jwk) }, store, now, fetchImpl);
    expect(result).toEqual({ sent: 1, alarms: 1 });
    expect(JSON.parse(bodies[0])).toMatchObject({ title: "Boleto: Celesc", body: "R$ 10" });
    expect((await store.subsFor("u1")).map((s) => s.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/ok"]);
    expect((await runDuePush({ VAPID_PRIVATE_JWK: JSON.stringify(jwk) }, store, now, fetchImpl)).alarms).toBe(0);
  });
});

describe("push · rotas", () => {
  const req = (path, { method = "POST", body, token } = {}) =>
    new Request(`https://clezio-ia.example.workers.dev${path}`, {
      method,
      headers: { Origin: ORIGIN, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  it("chave pública sem login; agendar exige login", async () => {
    const jwk = await vapidJwk();
    const env = { VAPID_PRIVATE_JWK: JSON.stringify(jwk), FIREBASE_PROJECT_ID: "proj", __TEST_KEYS__: [], __TEST_PUSH_STORE__: createMemoryPushStore() };
    const key = await worker.fetch(req("/api/push/key", { method: "GET" }), env);
    expect(key.status).toBe(200);
    expect((await key.json()).key).toBe(vapidPublicKey(jwk));
    const denied = await worker.fetch(req("/api/push/schedule", { body: { alarms: [] }, token: "x.y.z" }), env);
    expect(denied.status).toBe(401);
    const other = await worker.fetch(
      new Request("https://clezio-ia.example.workers.dev/api/push/key", { headers: { Origin: "https://evil.example.com" } }),
      env,
    );
    expect(other.status).toBe(403);
  });
});
