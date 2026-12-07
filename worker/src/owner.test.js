import { describe, expect, it } from "vitest";
import worker from "./index.js";
import { createMemoryStore } from "./store.js";

const ORIGIN = "https://jimmylprki-art.github.io";
const BASE = "https://clezio-ia.example.workers.dev";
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

const owner = (path, credential, init = {}) =>
  new Request(`${BASE}${path}`, { ...init, headers: { Origin: ORIGIN, "Content-Type": "application/json", Authorization: `Bearer ${credential}` } });

const submit = (code, body) =>
  new Request(`${BASE}/api/inbox?c=${encodeURIComponent(code)}`, {
    method: "POST",
    headers: { Origin: BASE, "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "supplier", payeeName: "Hortifruti", amount: "100", dueDate: "2026-12-20", method: "pix", ...body }),
  });

const codeOf = async (res) => new URL((await res.json()).url).searchParams.get("c");

async function setup() {
  const { keys, token } = await signer();
  const env = {
    OWNER_KEY: "chave-antiga",
    SUBMIT_CODE: "codigo-antigo-do-link",
    OWNER_UIDS: "dono-1",
    FIREBASE_PROJECT_ID: "proj",
    __TEST_KEYS__: keys,
    __TEST_STORE__: createMemoryStore(),
  };
  return { env, token };
}

describe("link por conta", () => {
  it("dono original: login ou chave antiga, com o link de sempre", async () => {
    const { env, token } = await setup();
    expect((await worker.fetch(owner("/api/inbox", await token("dono-1")), env)).status).toBe(200);
    expect((await worker.fetch(owner("/api/inbox", "chave-antiga"), env)).status).toBe(200);
    expect(await codeOf(await worker.fetch(owner("/api/link", await token("dono-1")), env))).toBe("codigo-antigo-do-link");
    expect((await worker.fetch(owner("/api/inbox", "errada"), env)).status).toBe(401);
  });

  it("conta nova ganha link próprio e só vê o que chega por ele", async () => {
    const { env, token } = await setup();
    const ana = await token("ana");
    const anaCode = await codeOf(await worker.fetch(owner("/api/link", ana), env));
    expect(anaCode).not.toBe("codigo-antigo-do-link");
    expect(anaCode.length).toBeGreaterThanOrEqual(30);
    // pedir de novo devolve o mesmo link
    expect(await codeOf(await worker.fetch(owner("/api/link", ana), env))).toBe(anaCode);

    expect((await worker.fetch(submit(anaCode, { payeeName: "Fornecedor da Ana" }), env)).status).toBe(201);
    expect((await worker.fetch(submit("codigo-antigo-do-link", { payeeName: "Fornecedor do dono" }), env)).status).toBe(201);

    const anaInbox = (await (await worker.fetch(owner("/api/inbox", ana), env)).json()).entries;
    const ownerInbox = (await (await worker.fetch(owner("/api/inbox", "chave-antiga"), env)).json()).entries;
    expect(anaInbox.map((e) => e.payeeName)).toEqual(["Fornecedor da Ana"]);
    expect(ownerInbox.map((e) => e.payeeName)).toEqual(["Fornecedor do dono"]);

    // a Ana não consegue mexer no lançamento do dono
    await worker.fetch(owner("/api/status", ana, { method: "POST", body: JSON.stringify({ updates: [{ id: ownerInbox[0].id, status: "paid" }] }) }), env);
    const after = (await (await worker.fetch(owner("/api/inbox", "chave-antiga"), env)).json()).entries;
    expect(after[0].status).toBe("pending");
  });

  it("trocar o link desliga o antigo na hora", async () => {
    const { env, token } = await setup();
    const dono = await token("dono-1");
    const novo = await codeOf(await worker.fetch(owner("/api/link/rotate", dono, { method: "POST" }), env));
    expect((await worker.fetch(new Request(`${BASE}/lancar?c=codigo-antigo-do-link`), env)).status).toBe(403);
    expect((await worker.fetch(new Request(`${BASE}/lancar?c=${novo}`), env)).status).toBe(200);
    expect(await codeOf(await worker.fetch(owner("/api/link", dono), env))).toBe(novo);
  });
});

describe("reset de todos os links (administrador)", () => {
  it("só o dono original pode; desliga os links de todas as contas e cada uma ganha um novo", async () => {
    const { env, token } = await setup();
    const ana = await token("ana");
    const anaOld = await codeOf(await worker.fetch(owner("/api/link", ana), env));

    const denied = await worker.fetch(owner("/api/admin/links/revoke-all", ana, { method: "POST" }), env);
    expect(denied.status).toBe(403);

    const ok = await worker.fetch(owner("/api/admin/links/revoke-all", await token("dono-1"), { method: "POST" }), env);
    expect(ok.status).toBe(200);

    expect((await worker.fetch(new Request(`${BASE}/lancar?c=${anaOld}`), env)).status).toBe(403);
    expect((await worker.fetch(new Request(`${BASE}/lancar?c=codigo-antigo-do-link`), env)).status).toBe(403);
    const anaNew = await codeOf(await worker.fetch(owner("/api/link", ana), env));
    expect(anaNew).not.toBe(anaOld);
    expect((await worker.fetch(new Request(`${BASE}/lancar?c=${anaNew}`), env)).status).toBe(200);
  });
});
