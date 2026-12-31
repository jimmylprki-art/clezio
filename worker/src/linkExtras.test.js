import { beforeEach, describe, expect, it } from "vitest";
import worker from "./index.js";
import { createMemoryStore } from "./store.js";

const BASE = "https://clezio-ia.example.workers.dev";
const SITE = "https://jimmylprki-art.github.io";
const CODE = "codigo-do-link-123";
const OWNER = "chave-do-dono-xyz";

let env;
beforeEach(() => {
  env = { SUBMIT_CODE: CODE, OWNER_KEY: OWNER, __TEST_STORE__: createMemoryStore() };
});

const form = (path, init = {}) =>
  worker.fetch(
    new Request(`${BASE}${path}${path.includes("?") ? "&" : "?"}c=${CODE}`, { ...init, headers: { Origin: BASE, "Content-Type": "application/json" } }),
    env,
  );
const owner = (path, init = {}, key = OWNER) =>
  worker.fetch(new Request(`${BASE}${path}`, { ...init, headers: { Origin: SITE, "Content-Type": "application/json", Authorization: `Bearer ${key}` } }), env);
const post = (body) => ({ method: "POST", body: JSON.stringify(body) });

describe("link · cadastrar", () => {
  it("pessoa nova e chave de quem já existe chegam na caixa do dono", async () => {
    await owner("/api/payees", { method: "PUT", body: JSON.stringify({ payees: [{ id: "p1", name: "Zé Motoboy", kind: "employee" }] }) });
    expect((await form("/api/register", post({ kind: "freelancer", name: "Ana", pixKey: "ana@x.com", submittedBy: "Marcos" }))).status).toBe(201);
    expect((await form("/api/register", post({ kind: "employee", payeeId: "p1", pixKey: "123" }))).status).toBe(201);
    const box = await (await owner("/api/inbox")).json();
    expect(box.registrations.map((r) => r.name)).toEqual(["Ana", "Zé Motoboy"]);
    await owner("/api/inbox/ack", post({ ids: [], registrationIds: box.registrations.map((r) => r.id) }));
    expect((await (await owner("/api/inbox")).json()).registrations).toEqual([]);
  });
  it("recusa cadastro vazio, tipo errado ou pessoa que não existe", async () => {
    expect((await form("/api/register", post({ kind: "employee", payeeId: "p1" }))).status).toBe(400);
    expect((await form("/api/register", post({ kind: "x", name: "Ana" }))).status).toBe(400);
    expect((await form("/api/register", post({ kind: "freelancer", name: "" }))).status).toBe(400);
  });
  it("link errado não cadastra", async () => {
    const res = await worker.fetch(new Request(`${BASE}/api/register?c=errado`, { ...post({ kind: "supplier", name: "X" }), headers: { "Content-Type": "application/json" } }), env);
    expect(res.status).toBe(403);
  });
});

describe("link · notas fiscais pendentes", () => {
  const request = { id: "bill-1", payeeName: "Zé Motoboy", amount: 500, paidAt: "2026-12-29" };

  it("dono publica, funcionário anexa, dono importa e dá baixa", async () => {
    expect((await owner("/api/invoices", { method: "PUT", body: JSON.stringify({ requests: [request] }) })).status).toBe(200);
    const list = (await (await form("/api/invoices")).json()).invoices;
    expect(list).toEqual([expect.objectContaining({ id: "bill-1", status: "open", amount: 500 })]);
    expect(JSON.stringify(list)).not.toContain("photo");

    expect((await form("/api/invoices/attach", post({ id: "bill-1", photo: "data:image/jpeg;base64,AAAA", submittedBy: "Zé" }))).status).toBe(200);
    expect((await form("/api/invoices/attach", post({ id: "bill-1", photo: "data:image/jpeg;base64,AAAA" }))).status).toBe(409);

    const box = await (await owner("/api/inbox")).json();
    expect(box.invoices).toEqual([expect.objectContaining({ id: "bill-1", sentBy: "Zé" })]);
    expect((await (await owner("/api/invoice-photo/bill-1")).json()).photo).toContain("data:image/jpeg");
    await owner("/api/inbox/ack", post({ ids: [], invoiceIds: ["bill-1"] }));
    expect((await (await owner("/api/inbox")).json()).invoices).toEqual([]);
    expect((await (await form("/api/invoices")).json()).invoices[0].status).toBe("done");
  });
  it("aceita PDF, recusa outro tipo de arquivo", async () => {
    await owner("/api/invoices", { method: "PUT", body: JSON.stringify({ requests: [request] }) });
    expect((await form("/api/invoices/attach", post({ id: "bill-1", photo: "data:text/html;base64,AAAA" }))).status).toBe(400);
    expect((await form("/api/invoices/attach", post({ id: "bill-1", photo: "data:application/pdf;base64,JVBER" }))).status).toBe(200);
  });
  it("nota que o dono anexou no app some do link", async () => {
    await owner("/api/invoices", { method: "PUT", body: JSON.stringify({ requests: [request] }) });
    await owner("/api/invoices", { method: "PUT", body: JSON.stringify({ requests: [] }) });
    expect((await (await form("/api/invoices")).json()).invoices).toEqual([]);
  });
  it("só o dono publica pedidos e vê a foto", async () => {
    expect((await owner("/api/invoices", { method: "PUT", body: JSON.stringify({ requests: [request] }) }, "chave-errada")).status).toBe(401);
    expect((await owner("/api/invoice-photo/bill-1", {}, "chave-errada")).status).toBe(401);
  });
  it("página do link tem as abas novas", async () => {
    const html = await (await worker.fetch(new Request(`${BASE}/lancar?c=${CODE}`), env)).text();
    expect(html).toContain("Cadastrar");
    expect(html).toContain("Notas fiscais pendentes");
  });
});
