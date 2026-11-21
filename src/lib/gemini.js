/**
 * Camada Gemini: OCR de boletos/comprovantes, conversa com grounding de busca
 * (Selic/CDI) e leitura de imagens.
 *
 * Sem `VITE_GEMINI_API_KEY` nada aqui é chamado — o app cai no Secretário local
 * (`localAdvisor.js`), que responde com os próprios dados do usuário.
 */
import { CATEGORY_NAMES, CATEGORY_TREE } from "./finance.js";
import { todayISO } from "./format.js";

const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
const proxyUrl = import.meta.env.VITE_GEMINI_PROXY_URL;

export const MODEL = import.meta.env.VITE_GEMINI_MODEL || "gemini-2.5-flash";
// A IA está habilitada se houver chave direta (dev) OU um proxy configurado (prod).
export const isAiEnabled = Boolean(apiKey || proxyUrl);
export const usesProxy = Boolean(proxyUrl);

let client = null;

/** O SDK entra por import dinâmico: sem chave, nada disso é baixado. */
async function getClient() {
  if (!isAiEnabled) throw new Error("IA desativada: defina VITE_GEMINI_API_KEY no .env.");
  if (!client) {
    const { GoogleGenAI } = await import("@google/genai");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

const SYSTEM_INSTRUCTION = `Você é o Clézio, secretário financeiro pessoal do usuário.
Regras:
- Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
- Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
- Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
- Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
- Não dê conselho de investimento como recomendação garantida: mostre a conta e os riscos.
- Nunca peça senha, número de cartão, CVV ou token de acesso.`;

const EXTRACTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: {
      type: "STRING",
      enum: ["bill", "expense"],
      description: "bill para boleto/fatura com vencimento; expense para compra já feita",
    },
    creditor: { type: "STRING", description: "Quem recebe (beneficiário) ou o estabelecimento" },
    description: { type: "STRING", description: "Descrição curta do lançamento" },
    amount: { type: "NUMBER", description: "Valor total em reais" },
    dueDate: { type: "STRING", description: "Vencimento no formato YYYY-MM-DD, se houver" },
    category: { type: "STRING", enum: CATEGORY_NAMES },
    subcategory: { type: "STRING" },
    confidence: { type: "NUMBER", description: "0 a 1: confiança na leitura" },
    notes: { type: "STRING", description: "Linha digitável, observações ou o que não ficou legível" },
  },
  required: ["kind", "description", "amount"],
  propertyOrdering: ["kind", "creditor", "description", "amount", "dueDate", "category", "subcategory", "confidence", "notes"],
};

const EXTRACTION_PROMPT = `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos.
Hoje é ${todayISO()}.
Se o documento trouxer vencimento sem ano, assuma o ano corrente e, se a data já passou mais de 6 meses, o próximo ano.
Categorias permitidas: ${CATEGORY_NAMES.join(", ")}.
Subcategorias conhecidas: ${Object.entries(CATEGORY_TREE)
  .map(([category, subs]) => `${category} (${subs.join("; ")})`)
  .join(" | ")}.
Se algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.`;

function friendlyError(error) {
  const message = String(error?.message ?? error);
  if (/API key|API_KEY|permission|401|403/i.test(message)) {
    return new Error("A chave da Gemini foi recusada. Confira VITE_GEMINI_API_KEY no .env.");
  }
  if (/quota|429|RESOURCE_EXHAUSTED/i.test(message)) {
    return new Error("Cota da Gemini esgotada. Tente novamente em alguns minutos ou use o modo local.");
  }
  if (/not found|404|model/i.test(message)) {
    return new Error(`O modelo "${MODEL}" não está disponível para esta chave. Ajuste VITE_GEMINI_MODEL.`);
  }
  return new Error(`Falha ao falar com a Gemini: ${message}`);
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("Não consegui ler o arquivo escolhido."));
    reader.readAsDataURL(file);
  });
}

/** OCR + interpretação de um boleto/comprovante fotografado. */
export async function extractFromImage(file) {
  try {
    const data = await fileToBase64(file);
    const mimeType = file.type || "image/jpeg";

    if (proxyUrl) {
      const response = await fetch(proxyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "extract", base64: data, mimeType }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body?.message || `Proxy respondeu ${response.status}.`);
      }
      return await response.json();
    }

    const ai = await getClient();
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        {
          role: "user",
          parts: [
            { text: EXTRACTION_PROMPT },
            { inlineData: { mimeType, data } },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: EXTRACTION_SCHEMA,
        temperature: 0.1,
      },
    });

    const text = response.text;
    if (!text) throw new Error("A IA não devolveu nenhum campo legível.");
    return JSON.parse(text);
  } catch (error) {
    throw friendlyError(error);
  }
}

/**
 * Conversa com o Secretário. `history` é a lista de mensagens já trocadas
 * ({role, text}) e o contexto vai resumido no começo da conversa.
 */
export async function askSecretary({ history = [], message, contextText }) {
  if (proxyUrl) {
    try {
      const response = await fetch(proxyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", history, message, contextText }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body?.message || `Proxy respondeu ${response.status}.`);
      }
      const data = await response.json();
      return { text: data.text ?? "Não consegui montar uma resposta agora.", sources: data.sources ?? [] };
    } catch (error) {
      throw friendlyError(error);
    }
  }

  try {
    const contents = [
      {
        role: "user",
        parts: [
          {
            text: `Contexto financeiro (JSON, hoje = ${todayISO()}):\n${contextText}`,
          },
        ],
      },
      {
        role: "model",
        parts: [{ text: "Contexto recebido. Pode perguntar." }],
      },
      ...history.slice(-8).map((entry) => ({
        role: entry.role === "assistant" ? "model" : "user",
        parts: [{ text: entry.text }],
      })),
      { role: "user", parts: [{ text: message }] },
    ];

    const ai = await getClient();
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ googleSearch: {} }],
        temperature: 0.4,
      },
    });

    const metadata = response.candidates?.[0]?.groundingMetadata;
    const sources = (metadata?.groundingChunks ?? [])
      .map((chunk) => chunk.web)
      .filter(Boolean)
      .map((web) => ({ title: web.title, uri: web.uri }));

    return { text: response.text ?? "Não consegui montar uma resposta agora.", sources };
  } catch (error) {
    throw friendlyError(error);
  }
}
