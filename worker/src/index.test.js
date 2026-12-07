import { describe, expect, it, vi } from "vitest";
import worker, { providerOrder } from "./index.js";

const ORIGIN = "https://jimmylprki-art.github.io";
const env = (extra = {}) => ({ GROQ_API_KEY: "g", GEMINI_API_KEY: "m", ...extra });

const post = (body, origin = ORIGIN) =>
  new Request("https://clezio-ia.example.workers.dev/", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });

const chatOk = (text) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });

function mockFetch(handler) {
  const fn = vi.fn(async (url, init) => handler(String(url), init));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("worker · chat", () => {
  it("responde pelo primeiro provedor com chave, sem expor a chave", async () => {
    const fetchMock = mockFetch((url) => (url.includes("groq") ? chatOk("Oi do Groq") : chatOk("outro")));
    const res = await worker.fetch(post({ action: "chat", message: "quanto devo?", contextText: "{}", history: [] }), env());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Oi do Groq", sources: [], provider: "groq" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer g");
    expect(JSON.parse(init.body).model).toBe("openai/gpt-oss-120b");
    const sent = JSON.parse(init.body);
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages.at(-1)).toEqual({ role: "user", content: "quanto devo?" });
  });

  it("cota esgotada no primeiro passa para o próximo", async () => {
    mockFetch((url) => (url.includes("groq") ? new Response("{}", { status: 429 }) : chatOk("Oi do Gemini")));
    const res = await worker.fetch(post({ action: "chat", message: "oi" }), env());
    expect((await res.json()).provider).toBe("gemini");
  });

  it("todos falham → 502 com diagnóstico por provedor, sem a chave", async () => {
    mockFetch((url) =>
      url.includes("groq")
        ? new Response(JSON.stringify({ error: { code: "model_not_found", message: "x" } }), { status: 404 })
        : new Response("{}", { status: 503 }),
    );
    const res = await worker.fetch(post({ action: "chat", message: "oi" }), env());
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe("all_providers_failed");
    expect(body.attempts).toEqual([
      { provider: "groq", result: "http_404:model_not_found" },
      { provider: "gemini", result: "http_503" },
      { provider: "openrouter", result: "no_key" },
    ]);
    expect(JSON.stringify(body)).not.toContain("Bearer");
  });

  it("pula provedor sem chave", async () => {
    const fetchMock = mockFetch(() => chatOk("ok"));
    await worker.fetch(post({ action: "chat", message: "oi" }), { GEMINI_API_KEY: "m" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("generativelanguage");
  });

  it("histórico vai limitado às 8 últimas mensagens", async () => {
    const fetchMock = mockFetch(() => chatOk("ok"));
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `m${i}` }));
    await worker.fetch(post({ action: "chat", message: "oi", history }), env());
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.messages.filter((m) => /^m\d+$/.test(m.content))).toHaveLength(8);
  });
});

describe("worker · extract (OCR)", () => {
  it("usa só provedores com visão e devolve o JSON lido", async () => {
    const fetchMock = mockFetch(() => chatOk('```json\n{"amount": 187.42, "creditor": "Enel"}\n```'));
    const res = await worker.fetch(post({ action: "extract", base64: "QUJD", mimeType: "image/jpeg" }), env());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ amount: 187.42, creditor: "Enel" });
    // Groq lê imagem com o modelo de visão atual (qwen), sem raciocínio antes do JSON
    expect(String(fetchMock.mock.calls[0][0])).toContain("groq");
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.model).toBe("qwen/qwen3.8-27b");
    expect(sent.reasoning_effort).toBe("none");
  });

  it("Groq com GROQ_VISION_MODEL configurado também lê imagem", async () => {
    const fetchMock = mockFetch(() => chatOk('{"amount": 10}'));
    await worker.fetch(post({ action: "extract", base64: "QUJD" }), env({ GROQ_VISION_MODEL: "modelo-visao" }));
    expect(String(fetchMock.mock.calls[0][0])).toContain("groq");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe("modelo-visao");
  });

  it("limite por minuto com retry-after curto: espera e tenta de novo no mesmo provedor", async () => {
    let calls = 0;
    mockFetch(() => (++calls === 1 ? new Response("{}", { status: 429, headers: { "retry-after": "7" } }) : chatOk('{"amount": 5}')));
    const res = await worker.fetch(post({ action: "extract", base64: "QUJD" }), env({ GEMINI_API_KEY: "", __TEST_NO_SLEEP__: true }));
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
  });

  it("limite por minuto longo: 502 com error rate_limited", async () => {
    mockFetch(() => new Response("{}", { status: 429, headers: { "retry-after": "300" } }));
    const res = await worker.fetch(post({ action: "extract", base64: "QUJD" }), env({ GEMINI_API_KEY: "", __TEST_NO_SLEEP__: true }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe("rate_limited");
  });

  it("comprovante (mode receipt) pede o valor efetivamente pago", async () => {
    const fetchMock = mockFetch(() => chatOk('{"amount": 250.1, "paidAt": "2026-12-06"}'));
    const res = await worker.fetch(post({ action: "extract", base64: "QUJD", mode: "receipt" }), env());
    expect(await res.json()).toMatchObject({ amount: 250.1 });
    const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content[0].text;
    expect(prompt).toContain("EFETIVAMENTE PAGO");
  });

  it("sem imagem → 400", async () => {
    const res = await worker.fetch(post({ action: "extract" }), env());
    expect(res.status).toBe(400);
  });
});

describe("worker · proteção", () => {
  it("origem fora da lista é recusada", async () => {
    const fetchMock = mockFetch(() => chatOk("ok"));
    const res = await worker.fetch(post({ action: "chat", message: "oi" }, "https://site-qualquer.com"), env());
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aceita localhost para desenvolvimento e origens extras configuradas", async () => {
    mockFetch(() => chatOk("ok"));
    expect((await worker.fetch(post({ action: "chat", message: "oi" }, "http://localhost:5173"), env())).status).toBe(200);
    const extra = env({ ALLOWED_ORIGINS: "https://meuapp.com" });
    expect((await worker.fetch(post({ action: "chat", message: "oi" }, "https://meuapp.com"), extra)).status).toBe(200);
  });

  it("preflight OPTIONS responde com CORS", async () => {
    const res = await worker.fetch(new Request("https://x/", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env());
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });

  it("GET e ação desconhecida são recusados", async () => {
    expect((await worker.fetch(new Request("https://x/", { headers: { Origin: ORIGIN } }), env())).status).toBe(405);
    expect((await worker.fetch(post({ action: "apagar" }), env())).status).toBe(400);
  });

  it("mensagem longa demais é recusada", async () => {
    const res = await worker.fetch(post({ action: "chat", message: "a".repeat(5000) }), env());
    expect(res.status).toBe(413);
  });
});

describe("providerOrder", () => {
  it("padrão Groq → Gemini → OpenRouter; configurável por AI_PROVIDERS", () => {
    expect(providerOrder({}).map((p) => p.id)).toEqual(["groq", "gemini", "openrouter"]);
    expect(providerOrder({ AI_PROVIDERS: "gemini, openrouter" }).map((p) => p.id)).toEqual(["gemini", "openrouter"]);
  });
});

describe("worker · limite por IP", () => {
  it("passa de 20 pedidos por minuto do mesmo IP → 429", async () => {
    mockFetch(() => chatOk("ok"));
    const fromIp = () => {
      const request = post({ action: "chat", message: "oi" });
      request.headers.set("CF-Connecting-IP", "203.0.113.9");
      return request;
    };
    const statuses = [];
    for (let i = 0; i < 21; i += 1) statuses.push((await worker.fetch(fromIp(), env())).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe("worker · login obrigatório na IA", () => {
  it("com FIREBASE_PROJECT_ID, recusa sem token (mesmo com Origin certo)", async () => {
    const fetchMock = mockFetch(() => chatOk("não deveria"));
    const res = await worker.fetch(post({ action: "chat", message: "oi" }), env({ FIREBASE_PROJECT_ID: "proj", __TEST_KEYS__: [] }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preflight libera o cabeçalho Authorization", async () => {
    const res = await worker.fetch(
      new Request("https://clezio-ia.example.workers.dev/", { method: "OPTIONS", headers: { Origin: ORIGIN } }),
      env(),
    );
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });
});
