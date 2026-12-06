import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ai.js lê import.meta.env no carregamento do módulo, então cada teste
 * define o ambiente, limpa o cache de módulos e importa de novo.
 * Todas as chaves são zeradas explicitamente para um .env local não vazar.
 */
const ENV_KEYS = [
  "VITE_AI_PROVIDERS",
  "VITE_GEMINI_API_KEY",
  "VITE_GROQ_API_KEY",
  "VITE_OPENROUTER_API_KEY",
  "VITE_AI_PROXY_URL",
  "VITE_OPENROUTER_PROXY_URL",
  "VITE_GEMINI_PROXY_URL",
];

async function loadAi(env = {}) {
  for (const key of ENV_KEYS) vi.stubEnv(key, env[key] ?? "");
  vi.resetModules();
  return import("../ai.js");
}

function memoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

const jsonResponse = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});

const chatOk = (text) => jsonResponse(200, { choices: [{ message: { content: text } }] });

const LOCAL = "Em dezembro você já comprometeu R$ 100,00.";
const ask = (ai, message = "onde está indo meu dinheiro?") =>
  ai.askSecretary({ message, contextText: "{}", history: [], localFallback: () => LOCAL });

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("providerLabel", () => {
  it("sem chave nem proxy diz modo local", async () => {
    const ai = await loadAi();
    expect(ai.providerLabel()).toBe("Modo local · sem chave");
  });

  it("com chave direta mostra o primeiro provedor pronto", async () => {
    const ai = await loadAi({ VITE_GROQ_API_KEY: "q" });
    expect(ai.providerLabel()).toBe("Groq · pronto");
  });
});

describe("askSecretary · fallback local", () => {
  it("responde com o modo local quando todos os provedores esgotam a cota", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g", VITE_GROQ_API_KEY: "q" });
    const fetchMock = vi.fn(async () => jsonResponse(429, {}, { "retry-after": "3600" }));
    vi.stubGlobal("fetch", fetchMock);

    expect(ai.isAiEnabled).toBe(true);
    const answer = await ask(ai);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(answer.provider).toBeNull();
    expect(answer.local).toBe(true);
    expect(answer.text).toContain(LOCAL);
    expect(answer.text).not.toBe("Modo local ativado.");
  });

  it("usa o modo local sem chamar a rede quando todos estão em cooldown", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g" });
    ai.markProviderExhausted("gemini", true);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const answer = await ask(ai);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(answer.text).toContain(LOCAL);
  });

  it("cai no modo local em falha de rede em vez de lançar erro", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));

    const answer = await ask(ai);

    expect(answer.text).toContain(LOCAL);
  });

  it("passa para o próximo provedor antes de recorrer ao modo local", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g", VITE_GROQ_API_KEY: "q" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => (String(url).includes("googleapis") ? jsonResponse(503, {}) : chatOk("resposta da Groq"))),
    );

    const answer = await ask(ai);

    expect(answer.text).toBe("resposta da Groq");
    expect(answer.provider.id).toBe("groq");
  });

  it("sem chave nenhuma devolve a resposta local direto", async () => {
    const ai = await loadAi();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(ai.isAiEnabled).toBe(false);
    const answer = await ask(ai);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(answer.text).toBe(LOCAL);
  });

  it("sem localFallback devolve uma mensagem genérica útil", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g" });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(500, {})));

    const answer = await ai.askSecretary({ message: "oi", contextText: "{}" });

    expect(answer.provider).toBeNull();
    expect(answer.text).toMatch(/IA agora/);
  });
});

describe("askSecretary · proxy", () => {
  const PROXY = "https://us-central1-demo.cloudfunctions.net/geminiProxy";

  it.each(["VITE_AI_PROXY_URL", "VITE_OPENROUTER_PROXY_URL", "VITE_GEMINI_PROXY_URL"])(
    "usa o proxy definido em %s",
    async (envKey) => {
      const ai = await loadAi({ [envKey]: PROXY });
      const fetchMock = vi.fn(async () => jsonResponse(200, { text: "resposta do servidor", sources: [] }));
      vi.stubGlobal("fetch", fetchMock);

      expect(ai.usesProxy).toBe(true);
      expect(ai.isAiEnabled).toBe(true);
      const answer = await ask(ai);

      expect(answer.text).toBe("resposta do servidor");
      expect(answer.provider.id).toBe("proxy");
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(PROXY);
      const body = JSON.parse(init.body);
      expect(body.action).toBe("chat");
      expect(body.message).toBe("onde está indo meu dinheiro?");
      expect(init.headers.Authorization).toBeUndefined();
    },
  );

  it("rótulo mostra IA online antes da 1ª pergunta e o provedor real depois", async () => {
    const ai = await loadAi({ VITE_AI_PROXY_URL: PROXY });
    expect(ai.providerLabel()).toBe("IA online · servidor");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(200, { text: "oi", sources: [], provider: "groq" })));
    await ask(ai);
    expect(ai.providerLabel()).toBe("Groq · via servidor");
  });

  it("cai no modo local quando o proxy falha", async () => {
    const ai = await loadAi({ VITE_AI_PROXY_URL: PROXY });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(429, { error: "rate_limited" })));

    const answer = await ask(ai);

    expect(answer.provider).toBeNull();
    expect(answer.text).toContain(LOCAL);
  });

  it("tenta as chaves diretas quando o proxy falha", async () => {
    const ai = await loadAi({ VITE_AI_PROXY_URL: PROXY, VITE_GEMINI_API_KEY: "g" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => (url === PROXY ? jsonResponse(500, {}) : chatOk("resposta da Gemini"))),
    );

    const answer = await ask(ai);

    expect(answer.text).toBe("resposta da Gemini");
    expect(answer.provider.id).toBe("gemini");
  });
});

describe("extractFromImage · proxy e fallback", () => {
  const PROXY = "https://us-central1-demo.cloudfunctions.net/geminiProxy";
  const boleto = { kind: "bill", creditor: "Enel", amount: 187.42, dueDate: "2026-12-10" };
  const file = { name: "boleto.jpg", type: "image/jpeg" };

  /** FileReader mínimo: o ambiente de teste é Node, sem DOM. */
  class FakeFileReader {
    readAsDataURL() {
      this.result = "data:image/jpeg;base64,QUJD";
      queueMicrotask(() => this.onload());
    }
  }

  beforeEach(() => {
    vi.stubGlobal("FileReader", FakeFileReader);
  });

  it("usa o proxy (action extract) quando configurado", async () => {
    const ai = await loadAi({ VITE_AI_PROXY_URL: PROXY });
    const fetchMock = vi.fn(async () => jsonResponse(200, boleto));
    vi.stubGlobal("fetch", fetchMock);

    const parsed = await ai.extractFromImage(file);

    expect(parsed.amount).toBe(187.42);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(PROXY);
    const body = JSON.parse(init.body);
    expect(body.action).toBe("extract");
    expect(body.base64).toBe("QUJD");
    expect(body.mimeType).toBe("image/jpeg");
  });

  it("tenta a chave direta quando o proxy falha", async () => {
    const ai = await loadAi({ VITE_AI_PROXY_URL: PROXY, VITE_GROQ_API_KEY: "q", VITE_GEMINI_API_KEY: "g" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => (url === PROXY ? jsonResponse(500, { error: "openrouter_error" }) : chatOk(JSON.stringify(boleto)))),
    );

    const parsed = await ai.extractFromImage(file);

    expect(parsed.creditor).toBe("Enel");
    // Groq sem modelo de visão configurado fica de fora do OCR
    expect(ai.lastProvider().id).toBe("gemini");
  });

  it("explica que dá para digitar à mão quando tudo falha", async () => {
    const ai = await loadAi({ VITE_GEMINI_API_KEY: "g" });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(429, {}, { "retry-after": "3600" })));

    await expect(ai.extractFromImage(file)).rejects.toThrow(/manualmente/);
  });

  it("sem chave nem proxy recusa sem chamar a rede", async () => {
    const ai = await loadAi();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(ai.extractFromImage(file)).rejects.toThrow(/manualmente/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
