import { describe, expect, it } from "vitest";
import { verifyIdToken } from "./firebaseAuth.js";

const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const keys = [{ ...jwk, kid: "k1" }];
  const sign = async (payload, header = { alg: "RS256", kid: "k1" }) => {
    const data = `${enc(header)}.${enc(payload)}`;
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString("base64url")}`;
  };
  return { keys, sign };
}

const NOW = 1_800_000_000_000;
const base = (over = {}) => ({
  aud: "proj",
  iss: "https://securetoken.google.com/proj",
  sub: "user-1",
  iat: NOW / 1000 - 10,
  exp: NOW / 1000 + 3000,
  ...over,
});

describe("verifyIdToken", () => {
  it("aceita token válido e devolve o uid", async () => {
    const { keys, sign } = await makeSigner();
    const token = await sign(base());
    expect(await verifyIdToken(token, "proj", { getKeys: async () => keys, now: NOW })).toBe("user-1");
  });

  it("recusa outro projeto, emissor, expirado ou assinatura trocada", async () => {
    const { keys, sign } = await makeSigner();
    const opts = { getKeys: async () => keys, now: NOW };
    expect(await verifyIdToken(await sign(base({ aud: "outro" })), "proj", opts)).toBeNull();
    expect(await verifyIdToken(await sign(base({ iss: "https://x" })), "proj", opts)).toBeNull();
    expect(await verifyIdToken(await sign(base({ exp: NOW / 1000 - 3600 })), "proj", opts)).toBeNull();
    const token = await sign(base());
    const tampered = token.replace(/\.[^.]+\./, `.${enc(base({ sub: "intruso" }))}.`);
    expect(await verifyIdToken(tampered, "proj", opts)).toBeNull();
  });

  it("recusa kid desconhecido, alg errado e lixo", async () => {
    const { keys, sign } = await makeSigner();
    const opts = { getKeys: async () => keys, now: NOW };
    expect(await verifyIdToken(await sign(base(), { alg: "RS256", kid: "zz" }), "proj", opts)).toBeNull();
    expect(await verifyIdToken(await sign(base(), { alg: "none", kid: "k1" }), "proj", opts)).toBeNull();
    expect(await verifyIdToken("abc", "proj", opts)).toBeNull();
    expect(await verifyIdToken("", "proj", opts)).toBeNull();
  });
});
