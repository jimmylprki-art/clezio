import { describe, expect, it } from "vitest";
import worker from "./index.js";
import { createMemoryStore } from "./store.js";

const ORIGIN = "https://jimmylprki-art.github.io";
const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

async function signer() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const keys = [{ ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" }];
  const token = async (sub) => {
    const now = Math.floor(Date.now() / 1000);
    const data = `${enc({ alg: "RS256", kid: "k1" })}.${enc({ aud: "proj", iss: "https://securetoken.google.com/proj", sub, iat: now - 5, exp: now + 3000 })}`;
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString("base64url")}`;
  };
  return { keys, token };
}

const get = (token) =>
  new Request("https://clezio-ia.example.workers.dev/api/inbox", { headers: { Origin: ORIGIN, Authorization: `Bearer ${token}` } });

describe("dono do link pelo login", () => {
  it("conta em OWNER_UIDS entra sem a chave; outra conta não", async () => {
    const { keys, token } = await signer();
    const env = {
      OWNER_KEY: "chave-antiga",
      OWNER_UIDS: "dono-1",
      FIREBASE_PROJECT_ID: "proj",
      __TEST_KEYS__: keys,
      __TEST_STORE__: createMemoryStore(),
    };
    expect((await worker.fetch(get(await token("dono-1")), env)).status).toBe(200);
    expect((await worker.fetch(get(await token("outra-conta")), env)).status).toBe(401);
    expect((await worker.fetch(get("chave-antiga"), env)).status).toBe(200);
    expect((await worker.fetch(get("errada"), env)).status).toBe(401);
  });
});
