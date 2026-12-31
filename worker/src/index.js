/**
 * Clézio · proxy de IA gratuito (Cloudflare Workers, plano grátis).
 *
 * O app chama este Worker em vez de falar direto com a IA, então nenhuma chave
 * vai para o site. As chaves ficam como secrets do Worker:
 *   GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY (use as que tiver).
 *
 * Contrato (o mesmo do proxy em functions/index.js, usado por src/lib/ai.js):
 *   POST { action: "chat", message, contextText, history } → { text, sources, provider }
 *   POST { action: "extract", base64, mimeType }          → campos lidos do boleto (JSON)
 * Se todos os provedores falharem: 502, e o app responde no modo local.
 *
 * Variáveis opcionais: AI_PROVIDERS ("groq,gemini,openrouter"), ALLOWED_ORIGINS
 * (origens extras separadas por vírgula), modelos *_MODEL / *_VISION_MODEL.
 */

import { verifyIdToken } from "./firebaseAuth.js";
import { handleInbox } from "./inbox.js";
import { handlePush, runDuePush } from "./push.js";
import { handleReceipts } from "./receipts.js";
import { createD1PushStore } from "./pushStore.js";
import { createD1Store } from "./store.js";

const PROVIDERS = {
  groq: {
    id: "groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    keyEnv: "GROQ_API_KEY",
    // llama-3.3-70b-versatile e llama-4-scout foram desligados pelo Groq em 2026.
    chatModel: (env) => env.GROQ_MODEL || "openai/gpt-oss-120b",
    // Modelo de visão disponível no Groq (dez/2026, docs/vision): lê boleto e nota.
    visionModel: (env) => env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b",
  },
  gemini: {
    id: "gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    keyEnv: "GEMINI_API_KEY",
    chatModel: (env) => env.GEMINI_MODEL || "gemini-3.8-flash",
    visionModel: (env) => env.GEMINI_MODEL || "gemini-3.8-flash",
  },
  openrouter: {
    id: "openrouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    keyEnv: "OPENROUTER_API_KEY",
    chatModel: (env) => env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
    visionModel: (env) => env.OPENROUTER_VISION_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
  },
};

const DEFAULT_ORIGINS = ["https://jimmylprki-art.github.io"];
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_MESSAGE = 2000;
const MAX_CONTEXT = 60_000;
const MAX_IMAGE_BASE64 = 6_000_000;
const RATE_PER_MINUTE = 20;

const SYSTEM_INSTRUCTION = `Você é o Clézio, secretário financeiro pessoal do usuário.
Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
Você não salva, altera nem apaga nada: nunca diga que lançou, cadastrou ou agendou; o app monta a ficha sozinho a partir da frase.
Nunca exija formato exato nem corrija o jeito que a pessoa fala: entenda frases livres ("gastei 150 no mercado", "50 gasolina", "o James me deve 80", "estou devendo 200 pro Carlos").
Sem data na frase, a data é hoje; não peça a data. Se faltar só o valor, pergunte apenas "Quanto foi?".
Nunca peça senha, número de cartão, CVV ou token de acesso.`;

const today = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // horário de Brasília

const extractionPrompt = () => `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos.
Hoje é ${today()}.
Se o documento trouxer vencimento sem ano, assuma o ano corrente e, se a data já passou mais de 6 meses, o próximo ano.
Categorias permitidas: Moradia, Alimentação, Transporte, Saúde, Lazer, Cartão de Crédito, Despesas Extras, Equipe, Fornecedores.
Se houver linha digitável ou código de barras de boleto, copie TODOS os números em "barcode" (só dígitos, 47 ou 48 números). Se não conseguir ler todos, deixe "barcode" de fora.
Responda APENAS com JSON: {"kind":"bill"|"expense","creditor","description","amount","dueDate":"AAAA-MM-DD","barcode","category","subcategory","confidence","notes"}.
Se algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.`;

const receiptPrompt = () => `Este é um comprovante de pagamento brasileiro (Pix, boleto pago, transferência). Hoje é ${today()}.
Extraia o valor EFETIVAMENTE PAGO (com juros e multa, se houver), não o valor original do documento.
Responda APENAS com JSON: {"isReceipt": true|false, "amount", "paidAt":"AAAA-MM-DD", "payee", "notes"}.
"isReceipt" só é true se a imagem mostra um pagamento JÁ FEITO; boleto a pagar, nota, foto qualquer ou agendamento é false. "payee" é quem recebeu.
Se não for um comprovante ou o valor estiver ilegível, deixe "amount" de fora e explique em "notes". Nunca invente valor.`;

export function providerOrder(env) {
  const ids = String(env.AI_PROVIDERS || "groq,gemini,openrouter")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return ids.map((id) => PROVIDERS[id]).filter(Boolean);
}

/* ------------------------------------------------------------- utilidades */

function allowedOrigin(request, env) {
  return originAllowed(request.headers.get("Origin") || "", env);
}

function originAllowed(origin, env) {
  const extra = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra].includes(origin) || LOCAL_ORIGIN.test(origin) ? origin : null;
}

function json(body, status, origin) {
  const headers = { "Content-Type": "application/json; charset=utf-8", Vary: "Origin" };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

// Limite por IP em memória: best-effort, por instância. Protege a cota grátis
// contra um loop no app ou alguém insistindo; não é um limite rígido.
const hits = new Map();
const FORM_RATE_PER_MINUTE = 30;

function rateLimited(ip, limit = RATE_PER_MINUTE) {
  const now = Date.now();
  const entry = hits.get(ip) ?? { count: 0, resetAt: now + 60_000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60_000;
  }
  entry.count += 1;
  hits.set(ip, entry);
  if (hits.size > 5000) hits.clear();
  return entry.count > limit;
}

function parseLenientJSON(text) {
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error("unreadable_json");
  }
}

/** Espera no máximo isto pelo limite por minuto antes de desistir (o app espera até 35 s). */
const MAX_RETRY_WAIT_S = 20;
const sleep = (ms, env) => (env?.__TEST_NO_SLEEP__ ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms)));

async function callProvider(provider, env, body) {
  const res = await fetch(provider.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env[provider.keyEnv]}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    // Mensagem curta do provedor (ex.: "model_not_found", "invalid_api_key"); nunca ecoa a chave.
    let code = "";
    try {
      const data = await res.json();
      code = String(data?.error?.code || data?.error?.type || data?.error?.status || "").replace(/[^\w.-]/g, "").slice(0, 40);
      // Limite estourado: qual (por minuto/dia, pedidos/tokens) e quanto o pedido pedia.
      const message = String(data?.error?.message || "");
      const kind = /\((TPM|TPD|RPM|RPD|ASH|ASD)\)/.exec(message)?.[1];
      const requested = /Requested\s+(\d+)/i.exec(message)?.[1];
      if (kind) code += `:${kind}`;
      if (requested) code += `:req${requested}`;
    } catch {
      /* corpo sem JSON */
    }
    const error = new Error(`http_${res.status}${code ? `:${code}` : ""}`);
    // Limite por minuto: o provedor diz em quantos segundos libera.
    const wait = Number(res.headers.get("retry-after"));
    if (res.status === 429 && Number.isFinite(wait)) error.retryAfter = wait;
    throw error;
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty");
  return text;
}

/**
 * Tenta cada provedor com chave, na ordem; devolve o primeiro que responder.
 * `attempts` diz o que aconteceu com cada um (só códigos, nunca chave ou
 * conteúdo), para diagnosticar um 502 sem abrir os logs.
 */
async function firstAnswer(env, buildBody, parse = (text) => text) {
  const attempts = [];
  for (const provider of providerOrder(env)) {
    if (!env[provider.keyEnv]) {
      attempts.push({ provider: provider.id, result: "no_key" });
      continue;
    }
    const body = buildBody(provider);
    if (!body.model) {
      attempts.push({ provider: provider.id, result: "no_model_for_task" }); // ex.: visão no Groq
      continue;
    }
    try {
      let text;
      try {
        text = await callProvider(provider, env, body);
      } catch (error) {
        // Muitas fotos seguidas: se libera em poucos segundos, espera e tenta mais uma vez.
        const wait = error?.retryAfter;
        if (!(wait >= 0 && wait <= MAX_RETRY_WAIT_S)) throw error;
        attempts.push({ provider: provider.id, result: `${error.message}:retry_${wait}s` });
        await sleep((wait + 0.5) * 1000, env);
        text = await callProvider(provider, env, body);
      }
      return { provider: provider.id, value: parse(text), attempts };
    } catch (error) {
      // cota, erro do provedor, timeout ou JSON ilegível: tenta o próximo
      const result = String(error?.name === "TimeoutError" ? "timeout" : error?.message || "error").slice(0, 60);
      attempts.push({ provider: provider.id, result });
      console.log(`clezio-ia: ${provider.id} falhou: ${result}`);
    }
  }
  return { attempts };
}

/* ------------------------------------------------------------------ ações */

async function chat(payload, env, origin) {
  const message = String(payload.message ?? "").trim();
  if (!message) return json({ error: "missing_message" }, 400, origin);
  if (message.length > MAX_MESSAGE) return json({ error: "message_too_long" }, 413, origin);
  const contextText = String(payload.contextText ?? "").slice(0, MAX_CONTEXT);
  const history = Array.isArray(payload.history) ? payload.history.slice(-8) : [];

  const messages = [
    { role: "system", content: SYSTEM_INSTRUCTION },
    { role: "user", content: `Contexto financeiro (JSON, hoje = ${today()}):\n${contextText}` },
    { role: "assistant", content: "Contexto recebido. Pode perguntar." },
    ...history.map((entry) => ({
      role: entry?.role === "assistant" ? "assistant" : "user",
      content: String(entry?.text ?? "").slice(0, MAX_MESSAGE),
    })),
    { role: "user", content: message },
  ];

  const answer = await firstAnswer(env, (provider) => ({
    model: provider.chatModel(env),
    messages,
    temperature: 0.4,
    max_tokens: 1024,
  }));
  if (!answer.provider) return json({ error: "all_providers_failed", attempts: answer.attempts }, 502, origin);
  return json({ text: answer.value, sources: [], provider: answer.provider }, 200, origin);
}

async function extract(payload, env, origin) {
  const base64 = String(payload.base64 ?? "");
  if (!base64) return json({ error: "missing_image" }, 400, origin);
  if (base64.length > MAX_IMAGE_BASE64) return json({ error: "image_too_large" }, 413, origin);
  const mimeType = /^image\/[a-z0-9.+-]+$/i.test(payload.mimeType ?? "") ? payload.mimeType : "image/jpeg";

  const answer = await firstAnswer(
    env,
    (provider) => ({
      model: provider.visionModel(env),
      // Qwen no Groq: sem "pensar em voz alta" antes do JSON (mais rápido e limpo).
      ...(provider.id === "groq" && /qwen/i.test(provider.visionModel(env) || "") ? { reasoning_effort: "none" } : {}),
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: payload.mode === "receipt" ? receiptPrompt() : extractionPrompt() },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
          ],
        },
      ],
      temperature: 0.1,
      max_tokens: 1024,
    }),
    parseLenientJSON,
  );
  if (!answer.provider) {
    const rateLimited = answer.attempts.some((a) => /http_429/.test(a.result));
    return json({ error: rateLimited ? "rate_limited" : "all_providers_failed", attempts: answer.attempts }, 502, origin);
  }
  return json(answer.value, 200, origin);
}

export default {
  /** Cron (wrangler.toml): a cada minuto envia os alarmes por push que chegaram na hora. */
  async scheduled(_event, env, ctx) {
    const store = env.__TEST_PUSH_STORE__ ?? createD1PushStore(env.DB);
    ctx.waitUntil(runDuePush(env, store).then((r) => r.alarms && console.log(`clezio-push: ${r.alarms} alarme(s), ${r.sent} envio(s)`)));
  },

  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/api/receipts" || path.startsWith("/api/receipts/")) {
      try {
        const store = env.__TEST_PUSH_STORE__ ?? createD1PushStore(env.DB);
        return await handleReceipts(request, env, store, {
          siteOrigin: (o) => (o ? originAllowed(o, env) : null),
          verify: (token) =>
            env.FIREBASE_PROJECT_ID && token.split(".").length === 3
              ? verifyIdToken(token, env.FIREBASE_PROJECT_ID, env.__TEST_KEYS__ ? { getKeys: async () => env.__TEST_KEYS__ } : {})
              : Promise.resolve(null),
        });
      } catch (error) {
        console.log(`clezio-receipts: erro em ${path}: ${String(error?.message ?? error).slice(0, 120)}`);
        return json({ error: "server_error" }, 500, originAllowed(request.headers.get("Origin") || "", env));
      }
    }
    if (path.startsWith("/api/push/")) {
      try {
        const store = env.__TEST_PUSH_STORE__ ?? createD1PushStore(env.DB);
        return await handlePush(request, env, store, {
          siteOrigin: (o) => (o ? originAllowed(o, env) : null),
          verify: (token) =>
            env.FIREBASE_PROJECT_ID
              ? verifyIdToken(token, env.FIREBASE_PROJECT_ID, env.__TEST_KEYS__ ? { getKeys: async () => env.__TEST_KEYS__ } : {})
              : Promise.resolve(null),
        });
      } catch (error) {
        console.log(`clezio-push: erro em ${path}: ${String(error?.message ?? error).slice(0, 120)}`);
        const origin = originAllowed(request.headers.get("Origin") || "", env);
        return json({ error: "server_error" }, 500, origin);
      }
    }
    if (path === "/lancar" || path.startsWith("/lancar/") || path.startsWith("/api/")) {
      // Erros também levam CORS para o site do dono: senão o navegador
      // mostra "sem conexão" quando o problema é configuração ou limite.
      const siteOrigin = originAllowed(request.headers.get("Origin") || "", env);
      const fail = (error, status) =>
        new Response(JSON.stringify({ error }), {
          status,
          headers: {
            "Content-Type": "application/json",
            ...(siteOrigin ? { "Access-Control-Allow-Origin": siteOrigin, Vary: "Origin" } : {}),
          },
        });
      const ip = request.headers.get("CF-Connecting-IP");
      const formPost = request.method === "POST" && (path === "/api/inbox" || path === "/api/register" || path === "/api/invoices/attach");
      if (formPost && ip && rateLimited(`form:${ip}`, FORM_RATE_PER_MINUTE)) {
        return fail("rate_limited", 429);
      }
      let store;
      try {
        store = env.__TEST_STORE__ ?? createD1Store(env.DB);
      } catch {
        return fail("storage_not_configured", 503);
      }
      try {
        const response = await handleInbox(request, env, store, {
          siteOrigin: (o) => (o ? originAllowed(o, env) : null),
          verifyUser: (token) =>
            env.FIREBASE_PROJECT_ID
              ? verifyIdToken(token, env.FIREBASE_PROJECT_ID, env.__TEST_KEYS__ ? { getKeys: async () => env.__TEST_KEYS__ } : {})
              : Promise.resolve(null),
        });
        if (response) return response;
      } catch (error) {
        console.log(`clezio-ia: erro em ${path}: ${String(error?.message ?? error).slice(0, 120)}`);
        return fail("server_error", 500);
      }
    }

    const origin = allowedOrigin(request, env);
    if (request.method === "OPTIONS") return json(null, origin ? 204 : 403, origin);
    if (!origin) return json({ error: "origin_not_allowed" }, 403, null);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);

    // Com FIREBASE_PROJECT_ID configurado, só usuários logados no Clézio usam a IA.
    if (env.FIREBASE_PROJECT_ID) {
      const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const uid = await verifyIdToken(token, env.FIREBASE_PROJECT_ID, env.__TEST_KEYS__ ? { getKeys: async () => env.__TEST_KEYS__ } : {});
      if (!uid) return json({ error: "unauthorized" }, 401, origin);
      if (rateLimited(`user:${uid}`)) return json({ error: "rate_limited" }, 429, origin);
    }

    const ip = request.headers.get("CF-Connecting-IP");
    if (ip && rateLimited(ip)) return json({ error: "rate_limited" }, 429, origin);

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "invalid_json" }, 400, origin);
    }

    if (payload?.action === "chat") return chat(payload, env, origin);
    if (payload?.action === "extract") return extract(payload, env, origin);
    return json({ error: "unknown_action" }, 400, origin);
  },
};
