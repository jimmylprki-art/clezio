/**
 * Senha numérica do app: abre o app (se ligado) e libera a baixa sem comprovante.
 * Na conta fica só o resumo (PBKDF2 com sal), nunca a senha. É uma trava de tela,
 * não criptografia dos dados.
 */
const ITERATIONS = 150_000;
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (text) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

export const validPin = (pin) => /^\d{4,8}$/.test(String(pin ?? ""));

async function derive(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(salt), iterations: ITERATIONS }, key, 256));
}

export async function makePin(pin) {
  if (!validPin(pin)) throw new Error("A senha precisa ter de 4 a 8 números.");
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(pin, salt) };
}

export const normalizePin = (raw) =>
  /^[0-9a-f]{32}$/.test(raw?.salt ?? "") && /^[0-9a-f]{64}$/.test(raw?.hash ?? "") ? { salt: raw.salt, hash: raw.hash } : null;

let failures = 0;
let blockedUntil = 0;

/** true/false; depois de 5 erros seguidos espera 30 segundos. */
export async function checkPin(pin, stored, now = Date.now()) {
  if (now < blockedUntil) throw new Error(`Muitas tentativas. Espere ${Math.ceil((blockedUntil - now) / 1000)} segundos.`);
  const ok = Boolean(stored) && (await derive(pin, stored.salt)) === stored.hash;
  failures = ok ? 0 : failures + 1;
  if (failures >= 5) {
    failures = 0;
    blockedUntil = now + 30_000;
  }
  return ok;
}

/* ---------------------------------------------- rosto ou digital do aparelho */

const FACE_KEY = "clezio.face.v1";
const box = () => (typeof localStorage === "undefined" ? null : localStorage);

/** O aparelho confere o rosto/digital; a credencial só existe aqui, então cada aparelho liga o seu. */
export async function faceAvailable() {
  try {
    return Boolean(await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.());
  } catch {
    return false;
  }
}
export const faceEnabled = (owner) => Boolean(box()?.getItem(`${FACE_KEY}:${owner}`));
export const disableFace = (owner) => box()?.removeItem(`${FACE_KEY}:${owner}`);

export async function enableFace(owner, name) {
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "Clézio" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: name || "clezio", displayName: name || "Clézio" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60_000,
    },
  });
  if (!credential) throw new Error("O aparelho não confirmou.");
  box()?.setItem(`${FACE_KEY}:${owner}`, hex(credential.rawId));
}

export async function unlockWithFace(owner) {
  const id = box()?.getItem(`${FACE_KEY}:${owner}`);
  if (!id) return false;
  const result = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: "public-key", id: fromHex(id), transports: ["internal"] }],
      userVerification: "required",
      timeout: 60_000,
    },
  });
  return Boolean(result);
}
