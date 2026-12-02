/**
 * Proxy serverless para o OpenRouter (Nemotron 3 Ultra).
 *
 * A chave do OpenRouter vive apenas no ambiente do servidor (secret OPENROUTER_API_KEY).
 * O cliente chama este endpoint em vez de falar direto com a OpenRouter, então a
 * chave nunca aparece no bundle do navegador.
 *
 * Deploy (Firebase Functions v2):
 *   firebase functions:secrets:set OPENROUTER_API_KEY
 *   firebase deploy --only functions:geminiProxy
 *
 * O cliente usa a URL resultante em VITE_GEMINI_PROXY_URL (mantido para compatibilidade).
 *
 * Limites: rate limit por IP em memória (best-effort, por instância) e teto de
 * gasto por requisição (MAX_OUTPUT_TOKENS). Para produção real, troque o rate
 * limit por um contador no Firestore/Redis e adicione autenticação do usuário.
 */

const { onRequest } = require("firebase-functions/v2/https");
const OpenAI = require("openai");
require("./alerts.js");
require("./webhook.js");

const MODEL = process.env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free";
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1";
const MAX_OUTPUT_TOKENS = 1024;
const RATE_LIMIT_PER_MINUTE = 30;

// Rate limit best-effort em memória (por instância da função).
const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const entry = buckets.get(ip) ?? { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  buckets.set(ip, entry);
  return entry.count > RATE_LIMIT_PER_MINUTE;
}

const CATEGORY_NAMES = [
  "Moradia", "Alimentação", "Transporte", "Saúde", "Lazer",
  "Cartão de Crédito", "Despesas Extras",
];

const EXTRACTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: { type: "STRING", enum: ["bill", "expense"] },
    creditor: { type: "STRING" },
    description: { type: "STRING" },
    amount: { type: "NUMBER" },
    dueDate: { type: "STRING" },
    category: { type: "STRING", enum: CATEGORY_NAMES },
    subcategory: { type: "STRING" },
    confidence: { type: "NUMBER" },
    notes: { type: "STRING" },
  },
  required: ["kind", "description", "amount"],
};

const SYSTEM_INSTRUCTION = `Você é o Clézio, secretário financeiro pessoal do usuário.
Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
Nunca peça senha, número de cartão, CVV ou token de acesso.`;

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const EXTRACTION_PROMPT = `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos.
Hoje é ${todayISO()}.
Se o documento trouxer vencimento sem ano, assuma o ano corrente e, se a data já passou mais de 6 meses, o próximo ano.
Categorias permitidas: Moradia, Alimentação, Transporte, Saúde, Lazer, Cartão de Crédito, Despesas Extras.
Se algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.`;

const SYSTEM_INSTRUCTION_CHAT = `Você é o Clézio, secretário financeiro pessoal do usuário.
Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
Nunca peça senha, número de cartão, CVV ou token de acesso.`;

exports.geminiProxy = onRequest(
  { cors: true, secrets: ["OPENROUTER_API_KEY"], region: "us-central1" },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }

    const ip = req.ip || req.headers["x-forwarded-for"] || "unknown";
    if (rateLimited(String(ip))) {
      res.status(429).json({ error: "rate_limited", message: "Muitas requisições. Tente novamente em instantes." });
      return;
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      res.status(500).json({ error: "missing_server_key", message: "OPENROUTER_API_KEY não configurada no servidor." });
      return;
    }

    const client = new OpenAI({
      apiKey,
      baseURL: "https://openrouter.ai/api/v1",
    });

    const { action, ...payload } = req.body ?? {};

    try {
      if (action === "extract") {
        const { base64, mimeType } = payload;
        if (!base64) {
          res.status(400).json({ error: "missing_image" });
          return;
        }
        const response = await client.chat.completions.create({
          model: MODEL,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos.\nHoje é ${todayISO()}.\nSe o documento trouxer vencimento sem ano, assuma o ano corrente e, se a data já passou mais de 6 meses, o próximo ano.\nCategorias permitidas: Moradia, Alimentação, Transporte, Saúde, Lazer, Cartão de Crédito, Despesas Extras.\nSe algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.`,
                },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${mimeType || "image/jpeg"};base64,${base64}`,
                  },
                },
              ],
            },
          ],
          response_format: { type: "json_object" },
          temperature: 0.1,
          max_tokens: MAX_OUTPUT_TOKENS,
        });
        const text = response.choices[0]?.message?.content;
        if (!text) throw new Error("A IA não devolveu nenhum campo legível.");
        res.json(JSON.parse(text));
        return;
      }

      if (action === "chat") {
        const { history = [], message, contextText } = payload;
        if (!message) {
          res.status(400).json({ error: "missing_message" });
          return;
        }
        const messages = [
          { role: "system", content: SYSTEM_INSTRUCTION },
          { role: "user", content: `Contexto financeiro (JSON, hoje = ${todayISO()}):\n${contextText ?? ""}` },
          { role: "assistant", content: "Contexto recebido. Pode perguntar." },
          ...history.slice(-8).map((entry) => ({
            role: entry.role === "assistant" ? "assistant" : "user",
            content: entry.text,
          })),
          { role: "user", content: message },
        ];
        const response = await client.chat.completions.create({
          model: MODEL,
          messages,
          temperature: 0.4,
          max_tokens: MAX_OUTPUT_TOKENS,
        });
        res.json({ text: response.choices[0]?.message?.content ?? "Não consegui montar uma resposta agora.", sources: [] });
        return;
      }

      res.status(400).json({ error: "unknown_action", message: `Ação desconhecida: ${action}` });
    } catch (error) {
      const message = String(error?.message ?? error);
      let status = 500;
      let code = "openrouter_error";
      if (/API key|API_KEY|permission|401|403/i.test(message)) { status = 401; code = "invalid_key"; }
      else if (/quota|429|RESOURCE_EXHAUSTED/i.test(message)) { status = 429; code = "quota_exhausted"; }
      else if (/not found|404|model/i.test(message)) { status = 400; code = "model_unavailable"; }
      res.status(status).json({ error: code, message });
    }
  },
);