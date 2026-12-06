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

const formReq = (path, init = {}) =>
  new Request(`${BASE}${path}`, { ...init, headers: { Origin: BASE, "Content-Type": "application/json", ...(init.headers ?? {}) } });

const ownerReq = (path, init = {}, key = OWNER) =>
  new Request(`${BASE}${path}`, {
    ...init,
    headers: { Origin: SITE, "Content-Type": "application/json", Authorization: `Bearer ${key}`, ...(init.headers ?? {}) },
  });

const submit = (body, code = CODE) =>
  worker.fetch(formReq(`/api/inbox?c=${code}`, { method: "POST", body: JSON.stringify(body) }), env);

const validEntry = (extra = {}) => ({
  submittedBy: "Marcos",
  kind: "supplier",
  payeeName: "Distribuidora Boa Safra",
  amount: "1.234,50",
  dueDate: "2026-12-10",
  method: "pix",
  pixKey: "boasafra@exemplo.com",
  description: "Verduras da semana",
  ...extra,
});

async function publishPayees(payees) {
  return worker.fetch(ownerReq("/api/payees", { method: "PUT", body: JSON.stringify({ payees }) }), env);
}

describe("formulário · acesso", () => {
  it("página com código certo abre; com código errado, 403", async () => {
    const ok = await worker.fetch(new Request(`${BASE}/lancar?c=${CODE}`), env);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toContain("text/html");
    const html = await ok.text();
    expect(html).toContain("Lançar conta");
    expect(html).not.toContain(OWNER);

    const bad = await worker.fetch(new Request(`${BASE}/lancar?c=errado`), env);
    expect(bad.status).toBe(403);
  });

  it("API com código errado ou sem código → 403", async () => {
    expect((await submit(validEntry(), "errado")).status).toBe(403);
    expect((await worker.fetch(formReq("/api/entries"), env)).status).toBe(403);
    expect((await worker.fetch(formReq("/api/payees?c=x"), env)).status).toBe(403);
  });

  it("sem SUBMIT_CODE configurado, nada abre", async () => {
    delete env.SUBMIT_CODE;
    expect((await worker.fetch(new Request(`${BASE}/lancar?c=`), env)).status).toBe(403);
  });
});

describe("formulário · envio", () => {
  it("lançamento válido entra na lista do formulário (sem foto) e na caixa do dono", async () => {
    const res = await submit(validEntry({ photo: "data:image/jpeg;base64,QUJD" }));
    expect(res.status).toBe(201);
    const { entry } = await res.json();
    expect(entry).toMatchObject({ payeeName: "Distribuidora Boa Safra", amount: 1234.5, status: "pending", hasPhoto: true });

    const form = await (await worker.fetch(formReq(`/api/entries?c=${CODE}`), env)).json();
    expect(form.entries).toHaveLength(1);
    expect(form.entries[0].photo).toBeUndefined();
    expect(form.entries[0].pixKey).toBeUndefined();

    const inbox = await (await worker.fetch(ownerReq("/api/inbox"), env)).json();
    expect(inbox.entries[0]).toMatchObject({ id: entry.id, pixKey: "boasafra@exemplo.com", hasPhoto: true });
    expect(inbox.entries[0].photo).toBeUndefined();
  });

  it.each([
    [{ amount: "0" }, "amount"],
    [{ amount: "abc" }, "amount"],
    [{ dueDate: "10/12/2026" }, "dueDate"],
    [{ method: "cheque" }, "method"],
    [{ payeeName: "" }, "payeeName"],
    [{ kind: "chefe" }, "kind"],
  ])("recusa %s", async (patch, field) => {
    const res = await submit(validEntry(patch));
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe(field);
  });

  it("funcionário/freelancer só da lista publicada", async () => {
    const res = await submit(validEntry({ kind: "employee", payeeId: "p-desconhecido", payeeName: "Fulano" }));
    expect(res.status).toBe(400);

    await publishPayees([{ id: "p1", name: "Ana Souza", kind: "employee", preferredMethod: "pix" }]);
    const ok = await submit(validEntry({ kind: "employee", payeeId: "p1", payeeName: "qualquer" }));
    expect(ok.status).toBe(201);
    // o nome vem do cadastro, não do que foi digitado
    expect((await ok.json()).entry.payeeName).toBe("Ana Souza");
  });

  it("foto grande demais → 413", async () => {
    const res = await submit(validEntry({ photo: `data:image/jpeg;base64,${"A".repeat(600_000)}` }));
    expect(res.status).toBe(413);
  });

  it("lista de quem recebe não expõe chave Pix de funcionário", async () => {
    await publishPayees([
      { id: "p1", name: "Ana", kind: "employee", pixKey: "000.000.000-00" },
      { id: "s1", name: "Boa Safra", kind: "supplier", pixKey: "boasafra@exemplo.com" },
    ]);
    const { payees } = await (await worker.fetch(formReq(`/api/payees?c=${CODE}`), env)).json();
    expect(payees.find((p) => p.id === "p1").pixKey).toBeUndefined();
    expect(payees.find((p) => p.id === "s1").pixKey).toBe("boasafra@exemplo.com");
  });
});

describe("dono · caixa de entrada e status", () => {
  it("chave errada → 401; origem estranha → 403", async () => {
    expect((await worker.fetch(ownerReq("/api/inbox", {}, "errada"), env)).status).toBe(401);
    const strange = new Request(`${BASE}/api/inbox`, { headers: { Origin: "https://outro.com", Authorization: `Bearer ${OWNER}` } });
    expect((await worker.fetch(strange, env)).status).toBe(403);
  });

  it("ack tira da caixa, mas o formulário continua vendo", async () => {
    const { entry } = await (await submit(validEntry())).json();
    const ack = await worker.fetch(ownerReq("/api/inbox/ack", { method: "POST", body: JSON.stringify({ ids: [entry.id] }) }), env);
    expect(ack.status).toBe(200);
    expect((await (await worker.fetch(ownerReq("/api/inbox"), env)).json()).entries).toHaveLength(0);
    expect((await (await worker.fetch(formReq(`/api/entries?c=${CODE}`), env)).json()).entries).toHaveLength(1);
  });

  it("status enviado pelo dono aparece no formulário", async () => {
    const { entry } = await (await submit(validEntry())).json();
    const res = await worker.fetch(
      ownerReq("/api/status", {
        method: "POST",
        body: JSON.stringify({ updates: [{ id: entry.id, status: "paid", paidAmount: 1234.5, paidAt: "2026-12-06T14:00:00" }] }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    const [seen] = (await (await worker.fetch(formReq(`/api/entries?c=${CODE}`), env)).json()).entries;
    expect(seen).toMatchObject({ status: "paid", paidAmount: 1234.5, paidAt: "2026-12-06T14:00:00" });
  });

  it("status inválido é ignorado", async () => {
    const { entry } = await (await submit(validEntry())).json();
    await worker.fetch(
      ownerReq("/api/status", { method: "POST", body: JSON.stringify({ updates: [{ id: entry.id, status: "hackeado" }] }) }),
      env,
    );
    const [seen] = (await (await worker.fetch(formReq(`/api/entries?c=${CODE}`), env)).json()).entries;
    expect(seen.status).toBe("pending");
  });

  it("foto só para o dono", async () => {
    const { entry } = await (await submit(validEntry({ photo: "data:image/jpeg;base64,QUJD" }))).json();
    const res = await worker.fetch(ownerReq(`/api/photo/${entry.id}`), env);
    expect(res.status).toBe(200);
    expect((await res.json()).photo).toBe("data:image/jpeg;base64,QUJD");
    expect((await worker.fetch(formReq(`/api/photo/${entry.id}?c=${CODE}`), env)).status).toBe(401);
  });

  it("/api/link devolve o endereço do formulário", async () => {
    const { url } = await (await worker.fetch(ownerReq("/api/link"), env)).json();
    expect(url).toBe(`${BASE}/lancar?c=${CODE}`);
  });

  it("a IA continua respondendo na raiz", async () => {
    const res = await worker.fetch(
      new Request(`${BASE}/`, { method: "POST", headers: { Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify({ action: "apagar" }) }),
      env,
    );
    expect(res.status).toBe(400);
  });
});

describe("correções da revisão", () => {
  it("chave Pix enviada para funcionário é descartada (só fornecedor leva chave pelo link)", async () => {
    await publishPayees([{ id: "p1", name: "Ana", kind: "employee" }]);
    const { entry } = await (await submit(validEntry({ kind: "employee", payeeId: "p1", pixKey: "chave-de-outra-pessoa" }))).json();
    const inbox = await (await worker.fetch(ownerReq("/api/inbox"), env)).json();
    expect(inbox.entries.find((e) => e.id === entry.id).pixKey).toBe("");
  });

  it("status enviado pelo dono tira o lançamento da caixa (não volta depois de excluído)", async () => {
    const { entry } = await (await submit(validEntry())).json();
    await worker.fetch(
      ownerReq("/api/status", { method: "POST", body: JSON.stringify({ updates: [{ id: entry.id, status: "cancelled", paidAmount: 0, paidAt: null }] }) }),
      env,
    );
    expect((await (await worker.fetch(ownerReq("/api/inbox"), env)).json()).entries).toHaveLength(0);
  });

  it("data impossível (30/02) é recusada", async () => {
    const res = await submit(validEntry({ dueDate: "2026-02-30" }));
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("dueDate");
  });

  it("paidAt fora do formato é descartado", async () => {
    const { entry } = await (await submit(validEntry())).json();
    await worker.fetch(
      ownerReq("/api/status", { method: "POST", body: JSON.stringify({ updates: [{ id: entry.id, status: "paid", paidAmount: 1, paidAt: "<img src=x onerror=alert(1)>" }] }) }),
      env,
    );
    const [seen] = (await (await worker.fetch(formReq(`/api/entries?c=${CODE}`), env)).json()).entries;
    expect(seen.paidAt).toBeNull();
  });

  it("erro interno nas rotas do dono responde JSON com CORS (não vira 'sem conexão')", async () => {
    env.__TEST_STORE__.listPending = async () => {
      throw new Error("D1 fora do ar");
    };
    const res = await worker.fetch(ownerReq("/api/inbox"), env);
    expect(res.status).toBe(500);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect((await res.json()).error).toBe("server_error");
  });

  it("sem banco configurado: 503 com CORS para o dono", async () => {
    delete env.__TEST_STORE__;
    const res = await worker.fetch(ownerReq("/api/inbox"), env);
    expect(res.status).toBe(503);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  });
});

