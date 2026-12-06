import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createExternalClient,
  flushStatusQueue,
  pendingStatusCount,
  queueStatus,
  readExternalConfig,
  saveExternalConfig,
} from "../externalSync.js";

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const fail = (status) => ({ ok: false, status, json: async () => ({ error: "x" }) });

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

describe("configuração", () => {
  it("usa a URL do Worker da IA como padrão e guarda a chave só no aparelho", () => {
    expect(readExternalConfig("https://clezio-ia.jimmylprki.workers.dev")).toEqual({
      url: "https://clezio-ia.jimmylprki.workers.dev",
      ownerKey: "",
    });
    saveExternalConfig({ url: "https://outro.workers.dev/", ownerKey: "  chave  " });
    expect(readExternalConfig("https://x")).toEqual({ url: "https://outro.workers.dev", ownerKey: "chave" });
  });
});

describe("cliente", () => {
  it("manda a chave do dono no cabeçalho e lê a caixa de entrada", async () => {
    const fetchImpl = vi.fn(async () => ok({ entries: [{ id: "ext-1" }] }));
    const client = createExternalClient({ url: "https://w.dev", ownerKey: "k" }, fetchImpl);
    expect(await client.fetchInbox()).toEqual([{ id: "ext-1" }]);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://w.dev/api/inbox");
    expect(init.headers.Authorization).toBe("Bearer k");
  });

  it("erro HTTP vira exceção com o status", async () => {
    const client = createExternalClient({ url: "https://w.dev", ownerKey: "errada" }, vi.fn(async () => fail(401)));
    await expect(client.fetchInbox()).rejects.toThrow(/401/);
  });

  it("sem configuração não chama a rede", async () => {
    const fetchImpl = vi.fn();
    const client = createExternalClient({ url: "", ownerKey: "" }, fetchImpl);
    expect(client.configured).toBe(false);
    await expect(client.fetchInbox()).rejects.toThrow(/configur/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("fila de status", () => {
  it("guarda o último status de cada lançamento", () => {
    queueStatus([{ id: "a", status: "partial", paidAmount: 10, paidAt: "x" }]);
    queueStatus([{ id: "a", status: "paid", paidAmount: 20, paidAt: "y" }, { id: "b", status: "pending", paidAmount: 0, paidAt: null }]);
    expect(pendingStatusCount()).toBe(2);
  });

  it("envia e esvazia; se falhar, mantém para a próxima vez", async () => {
    queueStatus([{ id: "a", status: "paid", paidAmount: 20, paidAt: "y" }]);
    const failing = createExternalClient({ url: "https://w.dev", ownerKey: "k" }, vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    expect(await flushStatusQueue(failing)).toBe(false);
    expect(pendingStatusCount()).toBe(1);

    const fetchImpl = vi.fn(async () => ok({ ok: true }));
    const client = createExternalClient({ url: "https://w.dev", ownerKey: "k" }, fetchImpl);
    expect(await flushStatusQueue(client)).toBe(true);
    expect(pendingStatusCount()).toBe(0);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.updates).toEqual([{ id: "a", status: "paid", paidAmount: 20, paidAt: "y" }]);
  });

  it("status novo que chega durante o envio não se perde", async () => {
    queueStatus([{ id: "a", status: "partial", paidAmount: 10, paidAt: "x" }]);
    const fetchImpl = vi.fn(async () => {
      queueStatus([{ id: "a", status: "paid", paidAmount: 20, paidAt: "y" }]);
      return ok({ ok: true });
    });
    await flushStatusQueue(createExternalClient({ url: "https://w.dev", ownerKey: "k" }, fetchImpl));
    expect(pendingStatusCount()).toBe(1);
  });
});
