/**
 * Webhook do WhatsApp Cloud API (dossiê 3.2, Fase 2).
 *
 * Endpoints:
 *   GET  /webhook  — verificação do hub.challenge (Meta)
 *   POST /webhook  — recebimento de mensagens e status
 *
 * Deploy: firebase deploy --only functions:webhook
 * URL resultante: https://<region>-<project>.cloudfunctions.net/webhook
 * Configure essa URL no painel da Meta (Webhook → Callback URL).
 */

const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
if (!admin.apps.length) admin.initializeApp();

const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;

// Idempotência: a Meta reentrega eventos. Persistimos messageId antes de agir.
async function alreadyProcessed(messageId) {
  const db = admin.firestore();
  const ref = db.collection("webhookEvents").doc(messageId);
  const snap = await ref.get();
  if (snap.exists) return true;
  await ref.set({ receivedAt: new Date().toISOString() });
  return false;
}

async function sendText(to, body) {
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) return;
  await fetch(`https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
  });
}

async function sendButtons(to, body, buttons) {
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) return;
  await fetch(`https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: body },
        action: {
          buttons: buttons.map((b) => ({
            type: "reply",
            reply: { id: b.id, title: b.title },
          })),
        },
      },
    }),
  });
}

// Parser simples (porta de localAdvisor.parseEntry): valor + categoria + data relativa.
function parseEntry(text) {
  const normalized = String(text ?? "").toLowerCase();
  const amountMatch = normalized.match(/(\d{1,3}(?:[.\s]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
  const amount = amountMatch ? Number(amountMatch[1].replace(/\s/g, "").replace(/\./g, "").replace(",", ".")) : 0;
  // categoria por palavra-chave
  const categories = {
    "Alimentação": ["mercado", "supermercado", "restaurante", "lanche", "comida", "ifood", "rappi"],
    "Transporte": ["uber", "taxi", "ônibus", "metro", "combustivel", "gasolina", "estacionamento"],
    "Moradia": ["aluguel", "luz", "agua", "internet", "condominio"],
    "Saúde": ["farmacia", "medico", "consulta", "exame", "academia"],
    "Lazer": ["cinema", "show", "bar", "viagem", "lazer"],
  };
  let category = "Despesas Extras";
  for (const [cat, words] of Object.entries(categories)) {
    if (words.some((w) => normalized.includes(w))) { category = cat; break; }
  }
  // data relativa
  let date = new Date();
  if (/ontem/i.test(normalized)) date.setDate(date.getDate() - 1);
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { amount, category, subcategory: "Outros", date: iso, description: text.trim() };
}

async function handleTextMessage(from, text, messageId) {
  const parsed = parseEntry(text);
  if (!parsed.amount || parsed.amount <= 0) {
    await sendText(from, "Não entendi o valor. Tente: “gastei 42,90 no mercado”.");
    return;
  }

  // Guarda rascunho pendente de confirmação (substitui consumedAsks em memória).
  const db = admin.firestore();
  const draft = { ...parsed, messageId, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() };
  await db.collection("users").doc(from).collection("pendingConfirmations").doc(messageId).set(draft);

  await sendButtons(
    from,
    `Entendi: ${parsed.description} — R$ ${parsed.amount.toFixed(2)} em ${parsed.category}. Confirmar?`,
    [
      { id: `confirm_${messageId}`, title: "Confirmar" },
      { id: `cancel_${messageId}`, title: "Cancelar" },
    ],
  );
}

async function downloadWhatsAppMedia(mediaId) {
  if (!WHATSAPP_TOKEN || !mediaId) return null;
  const metaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
  });
  if (!metaRes.ok) return null;
  const meta = await metaRes.json();
  if (!meta.url) return null;
  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
  });
  if (!fileRes.ok) return null;
  const buffer = await fileRes.arrayBuffer();
  return { buffer, mimeType: meta.mime_type || "audio/ogg" };
}

async function transcribeAudio(buffer, mimeType) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const { GoogleGenAI } = require("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const base64 = Buffer.from(buffer).toString("base64");
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          { text: "Transcreva este áudio em português do Brasil. Retorne apenas o texto falado, sem comentários." },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    config: { temperature: 0.1 },
  });
  return response.text?.trim() || null;
}

async function handleAudioMessage(from, mediaId, messageId) {
  await sendText(from, "Recebi o áudio, transcrevendo…");
  const media = await downloadWhatsAppMedia(mediaId);
  if (!media) {
    await sendText(from, "Não consegui baixar o áudio. Tente enviar como texto.");
    return;
  }
  let transcription;
  try {
    transcription = await transcribeAudio(media.buffer, media.mimeType);
  } catch (err) {
    await sendText(from, "Falha ao transcrever o áudio. Tente enviar como texto.");
    return;
  }
  if (!transcription) {
    await sendText(from, "Não entendi o áudio. Tente enviar como texto.");
    return;
  }
  await sendText(from, `Transcrição: "${transcription}"`);
  await handleTextMessage(from, transcription, messageId);
}

const EXTRACTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: { type: "STRING", enum: ["bill", "expense"] },
    creditor: { type: "STRING" },
    description: { type: "STRING" },
    amount: { type: "NUMBER" },
    dueDate: { type: "STRING" },
    category: { type: "STRING", enum: ["Moradia", "Alimentação", "Transporte", "Saúde", "Lazer", "Cartão de Crédito", "Despesas Extras"] },
    subcategory: { type: "STRING" },
    confidence: { type: "NUMBER" },
    notes: { type: "STRING" },
  },
  required: ["kind", "description", "amount"],
};

async function handleImageMessage(from, mediaId, messageId) {
  await sendText(from, "Recebi a imagem, lendo o documento…");
  const media = await downloadWhatsAppMedia(mediaId);
  if (!media) {
    await sendText(from, "Não consegui baixar a imagem. Tente enviar de novo.");
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    await sendText(from, "OCR indisponível no servidor (chave da Gemini não configurada).");
    return;
  }

  let parsed;
  try {
    const { GoogleGenAI } = require("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const base64 = Buffer.from(media.buffer).toString("base64");
    const today = new Date().toISOString().slice(0, 10);
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos. Hoje é ${today}. Se o documento trouxer vencimento sem ano, assuma o ano corrente. Categorias permitidas: Moradia, Alimentação, Transporte, Saúde, Lazer, Cartão de Crédito, Despesas Extras. Se algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.`,
            },
            { inlineData: { mimeType: media.mimeType || "image/jpeg", data: base64 } },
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
    if (!text) throw new Error("sem resposta");
    parsed = JSON.parse(text);
  } catch (err) {
    await sendText(from, "Falha ao ler a imagem. Tente enviar como texto ou foto mais nítida.");
    return;
  }

  if (!parsed?.amount) {
    await sendText(from, "Não consegui extrair o valor. Tente uma foto mais nítida ou digite o valor.");
    return;
  }

  const kind = parsed.kind === "bill" ? "bill" : "expense";
  const summary = `${parsed.description || "Lançamento"} — R$ ${Number(parsed.amount).toFixed(2)}${parsed.dueDate ? ` (venc. ${parsed.dueDate})` : ""} em ${parsed.category || "Despesas Extras"}`;

  const db = admin.firestore();
  const draft = {
    kind,
    creditor: parsed.creditor || "",
    description: parsed.description || "Lançamento",
    amount: Number(parsed.amount),
    dueDate: parsed.dueDate || null,
    category: parsed.category || "Despesas Extras",
    subcategory: parsed.subcategory || "Outros",
    confidence: parsed.confidence ?? 0.5,
    notes: parsed.notes || "",
    messageId,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  };
  await db.collection("users").doc(from).collection("pendingConfirmations").doc(messageId).set(draft);

  await sendButtons(
    from,
    `Li o documento: ${summary}. Confiança ${Math.round((parsed.confidence ?? 0.5) * 100)}%. Confirmar?`,
    [
      { id: `confirm_${messageId}`, title: "Confirmar" },
      { id: `cancel_${messageId}`, title: "Cancelar" },
    ],
  );
}

async function handleButtonReply(from, buttonId, messageId) {
  const db = admin.firestore();
  if (buttonId.startsWith("confirm_")) {
    const origId = buttonId.replace("confirm_", "");
    const draftSnap = await db.collection("users").doc(from).collection("pendingConfirmations").doc(origId).get();
    if (!draftSnap.exists) {
      await sendText(from, "Rascunho expirado. Envie o lançamento de novo.");
      return;
    }
    const draft = draftSnap.data();
    if (draft.kind === "bill") {
      await db.collection("users").doc(from).collection("bills").add({
        creditor: draft.creditor || draft.description,
        category: draft.category,
        subcategory: draft.subcategory,
        totalAmount: draft.amount,
        paidAmount: 0,
        dueDate: draft.dueDate || new Date().toISOString().slice(0, 10),
        notes: draft.notes || "",
        alertsSent: {},
        createdAt: new Date().toISOString(),
        source: "whatsapp",
      });
      await sendText(from, `Boleto salvo: ${draft.creditor || draft.description} — R$ ${draft.amount.toFixed(2)} (venc. ${draft.dueDate}).`);
    } else {
      await db.collection("users").doc(from).collection("expenses").add({
        description: draft.description,
        amount: draft.amount,
        category: draft.category,
        subcategory: draft.subcategory,
        date: `${draft.date}T12:00:00`,
        cardId: null,
        createdAt: new Date().toISOString(),
        source: "whatsapp",
      });
      await sendText(from, `Lançamento salvo: ${draft.description} — R$ ${draft.amount.toFixed(2)}.`);
    }
    await db.collection("users").doc(from).collection("pendingConfirmations").doc(origId).delete();
  } else if (buttonId.startsWith("cancel_")) {
    const origId = buttonId.replace("cancel_", "");
    await db.collection("users").doc(from).collection("pendingConfirmations").doc(origId).delete();
    await sendText(from, "Cancelado. Envie de novo quando quiser.");
  }
}

exports.webhook = onRequest({ cors: true }, async (req, res) => {
  // Verificação do hub.challenge (GET)
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && token === VERIFY_TOKEN) {
      res.status(200).send(challenge);
    } else {
      res.status(403).send("Forbidden");
    }
    return;
  }

  if (req.method !== "POST") {
    res.status(405).send("Method not allowed");
    return;
  }

  const body = req.body;
  if (body?.object !== "whatsapp_business_account") {
    res.status(200).send("OK");
    return;
  }

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value ?? {};
      for (const msg of value.messages ?? []) {
        if (await alreadyProcessed(msg.id)) continue;
        const from = msg.from;
        if (msg.type === "text") {
          await handleTextMessage(from, msg.text?.body ?? "", msg.id);
        } else if (msg.type === "interactive") {
          const btnId = msg.interactive?.button_reply?.id;
          if (btnId) await handleButtonReply(from, btnId, msg.id);
        } else if (msg.type === "audio") {
          await handleAudioMessage(from, msg.audio?.id, msg.id);
        } else if (msg.type === "image") {
          await handleImageMessage(from, msg.image?.id, msg.id);
        } else if (msg.type === "document") {
          await sendText(from, "Recebi o documento. Por enquanto, envie como foto (imagem) para leitura de boleto.");
        }
      }
    }
  }

  res.status(200).send("OK");
});
