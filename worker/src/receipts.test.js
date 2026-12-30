import { describe, expect, it } from "vitest";
import worker from "./index.js";
import { createMemoryPushStore } from "./pushStore.js";

const ORIGIN = "https://jimmylprki-art.github.io";
const BASE = "https://clezio-ia.example.workers.dev";
const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD";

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

const req = (path, token, init = {}) =>
  new Request(`${BASE}${path}`, { ...init, headers: { Origin: ORIGIN, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

describe("comprovantes", () => {
  it("guarda e devolve só para a própria conta", async () => {
    const { keys, token } = await signer();
    const env = { FIREBASE_PROJECT_ID: "proj", __TEST_KEYS__: keys, __TEST_PUSH_STORE__: createMemoryPushStore() };
    const ana = await token("ana");
    const res = await worker.fetch(req("/api/receipts", ana, { method: "POST", body: JSON.stringify({ photo: PHOTO }) }), env);
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const got = await worker.fetch(req(`/api/receipts/${id}`, ana), env);
    expect((await got.json()).photo).toBe(PHOTO);
    expect((await worker.fetch(req(`/api/receipts/${id}`, await token("outro")), env)).status).toBe(404);
  });

  it("sem login ou com arquivo que não é imagem, recusa", async () => {
    const { keys, token } = await signer();
    const env = { FIREBASE_PROJECT_ID: "proj", __TEST_KEYS__: keys, __TEST_PUSH_STORE__: createMemoryPushStore() };
    expect((await worker.fetch(req("/api/receipts", null, { method: "POST", body: JSON.stringify({ photo: PHOTO }) }), env)).status).toBe(401);
    const bad = await worker.fetch(req("/api/receipts", await token("ana"), { method: "POST", body: JSON.stringify({ photo: "data:text/html;base64,PHNjcmlwdD4=" }) }), env);
    expect(bad.status).toBe(400);
  });
});

describe("lista de comprovantes", () => {
  it("lista só os da própria conta, com a descrição limpa", async () => {
    const { keys, token } = await signer();
    const env = { FIREBASE_PROJECT_ID: "proj", __TEST_KEYS__: keys, __TEST_PUSH_STORE__: createMemoryPushStore() };
    const ana = await token("ana");
    const meta = { creditor: "Enel", amount: "245.9", date: "2026-12-10T10:00", category: "Moradia", lixo: "x".repeat(5000) };
    await worker.fetch(req("/api/receipts", ana, { method: "POST", body: JSON.stringify({ photo: PHOTO, meta }) }), env);
    await worker.fetch(req("/api/receipts", await token("bia"), { method: "POST", body: JSON.stringify({ photo: PHOTO }) }), env);
    const res = await worker.fetch(req("/api/receipts", ana), env);
    const { items } = await res.json();
    expect(items).toHaveLength(1);
    expect(items[0].meta).toEqual({ kind: "payment", direction: "pay", creditor: "Enel", category: "Moradia", date: "2026-12-10", amount: 245.9 });
    expect(items[0].photo).toBeUndefined();
    expect((await worker.fetch(req("/api/receipts"), env)).status).toBe(401);
  });
});
