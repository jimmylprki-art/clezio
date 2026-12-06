/**
 * Web Push sem biblioteca (só WebCrypto, roda no Cloudflare Workers):
 * - VAPID (RFC 8292): JWT ES256 que identifica o servidor para o Google/Apple.
 * - Criptografia do conteúdo aes128gcm (RFC 8291): só o celular inscrito lê.
 *
 * Chave privada: secret VAPID_PRIVATE_JWK (JSON de uma chave EC P-256).
 * A pública sai da própria privada (x, y), então não há segunda chave para guardar.
 */

const enc = new TextEncoder();

export function b64urlToBytes(value) {
  const base64 = String(value).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(value).length / 4) * 4, "=");
  const binary = atob(base64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function bytesToB64url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

export function parseVapidKey(secret) {
  const jwk = typeof secret === "string" ? JSON.parse(secret) : secret;
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y) throw new Error("vapid_key_invalid");
  return { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d };
}

/** Chave pública no formato que o navegador pede (applicationServerKey): 0x04 || x || y. */
export function vapidPublicKey(jwk) {
  return bytesToB64url(concat(new Uint8Array([4]), b64urlToBytes(jwk.x), b64urlToBytes(jwk.y)));
}

/** Cabeçalho Authorization do VAPID para o serviço de push daquele endpoint. */
export async function vapidAuthorization(endpoint, jwk, subject, now = Date.now()) {
  const header = bytesToB64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64url(
    enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })),
  );
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${bytesToB64url(signature)}, k=${vapidPublicKey(jwk)}`;
}

async function hkdf(salt, ikm, info, bits) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits));
}

/**
 * Cifra o conteúdo para uma inscrição (p256dh e auth do navegador).
 * `local` (par ECDH) e `salt` só são passados nos testes.
 */
export async function encryptPayload(payload, p256dh, auth, { local, salt } = {}) {
  const uaPublic = b64urlToBytes(p256dh);
  const authSecret = b64urlToBytes(auth);
  const pair = local ?? (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, pair.privateKey, 256));

  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 256);
  const recordSalt = salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(recordSalt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(recordSalt, ikm, enc.encode("Content-Encoding: nonce\0"), 96);

  const plaintext = concat(typeof payload === "string" ? enc.encode(payload) : payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext));

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(recordSalt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

/**
 * Envia um push. Devolve { ok, gone } — gone = inscrição não existe mais
 * (o celular desinstalou ou tirou a permissão) e deve ser apagada.
 */
export async function sendPush(subscription, data, { jwk, subject, fetchImpl = fetch, ttl = 6 * 3600 }) {
  const body = await encryptPayload(JSON.stringify(data), subscription.p256dh, subscription.auth);
  const res = await fetchImpl(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, jwk, subject),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttl),
      Urgency: "high",
    },
    body,
  });
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}
