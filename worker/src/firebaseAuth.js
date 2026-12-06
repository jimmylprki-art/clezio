/**
 * Confere o token de sessão do Firebase (ID token) sem SDK: assinatura RS256
 * com as chaves públicas do Google, emissor, público (projeto) e validade.
 * Assim a IA só atende quem está logado no Clézio — o cabeçalho Origin sozinho
 * qualquer um falsifica fora do navegador.
 */

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const CLOCK_SKEW = 60; // segundos

let cachedKeys = null; // { keys, expiresAt }

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

/** Chaves públicas do Google, guardadas pelo tempo que o Google mandar (max-age). */
export async function googleKeys(fetchImpl = fetch, now = Date.now()) {
  if (cachedKeys && cachedKeys.expiresAt > now) return cachedKeys.keys;
  const res = await fetchImpl(JWKS_URL);
  if (!res.ok) throw new Error("jwks_unavailable");
  const data = await res.json();
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.("Cache-Control") || "")?.[1] || 3600);
  cachedKeys = { keys: data.keys || [], expiresAt: now + maxAge * 1000 };
  return cachedKeys.keys;
}

export function resetKeyCache() {
  cachedKeys = null;
}

/**
 * Devolve o uid se o token for válido para o projeto; senão null.
 * `getKeys` permite testar sem rede.
 */
export async function verifyIdToken(token, projectId, { getKeys = googleKeys, now = Date.now() } = {}) {
  if (!token || !projectId) return null;
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  let header;
  let payload;
  try {
    header = decodePart(parts[0]);
    payload = decodePart(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !header.kid) return null;

  const seconds = Math.floor(now / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) return null;
  if (!(payload.exp > seconds - CLOCK_SKEW)) return null;
  if (!(payload.iat <= seconds + CLOCK_SKEW)) return null;

  let keys;
  try {
    keys = await getKeys();
  } catch {
    return null;
  }
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) return null;

  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      base64UrlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    return valid ? payload.sub : null;
  } catch {
    return null;
  }
}
