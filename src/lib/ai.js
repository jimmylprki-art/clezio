import { idToken } from './auth.js'

// src/lib/ai.js
const DEFAULT_PROVIDERS = [
  {
    id: 'gemini',
    label: 'Gemini',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    chatModel: import.meta.env.VITE_GEMINI_MODEL || 'gemini-3.8-flash',
    visionModel: import.meta.env.VITE_GEMINI_MODEL || 'gemini-3.8-flash',
    vision: true,
    apiKeyEnv: 'VITE_GEMINI_API_KEY',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseURL: 'https://api.groq.com/openai/v1',
    // llama-3.3-70b-versatile e llama-4-scout foram desligados pelo Groq em 2026.
    chatModel: import.meta.env.VITE_GROQ_MODEL || 'openai/gpt-oss-120b',
    visionModel: import.meta.env.VITE_GROQ_VISION_MODEL || null,
    vision: Boolean(import.meta.env.VITE_GROQ_VISION_MODEL),
    apiKeyEnv: 'VITE_GROQ_API_KEY',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseURL: 'https://openrouter.ai/api/v1',
    chatModel: import.meta.env.VITE_OPENROUTER_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free',
    visionModel: import.meta.env.VITE_OPENROUTER_VISION_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free',
    vision: true,
    apiKeyEnv: 'VITE_OPENROUTER_API_KEY',
  },
]

function getProvidersOrder() {
  const envOrder = import.meta.env.VITE_AI_PROVIDERS
  if (!envOrder) return DEFAULT_PROVIDERS
  const order = envOrder.split(',').map(s => s.trim()).filter(Boolean)
  const byId = Object.fromEntries(DEFAULT_PROVIDERS.map(p => [p.id, p]))
  return order.map(id => byId[id]).filter(Boolean)
}

export const PROVIDERS = getProvidersOrder()

// URL do proxy serverless (functions/index.js). VITE_GEMINI_PROXY_URL é mantido
// por compatibilidade com builds antigos.
const proxyUrl =
  import.meta.env.VITE_AI_PROXY_URL ||
  import.meta.env.VITE_OPENROUTER_PROXY_URL ||
  import.meta.env.VITE_GEMINI_PROXY_URL ||
  ''
export const usesProxy = Boolean(proxyUrl)
const PROXY_PROVIDER = { id: 'proxy', label: 'IA online · servidor', chatModel: 'proxy' }

const hasAnyKey = PROVIDERS.some(p => import.meta.env[p.apiKeyEnv])
export const isAiEnabled = Boolean(hasAnyKey || proxyUrl)

export const MODEL = PROVIDERS[0]?.chatModel || 'gemini-3.8-flash'

// Erros que fazem a cadeia pular para o próximo provedor em vez de abortar.
const RETRYABLE_STATUS = [401, 402, 403, 404, 429, 500, 502, 503, 504]

let lastUsedProvider = null
const PROVIDER_NAMES = { groq: 'Groq', gemini: 'Gemini', openrouter: 'OpenRouter' }

/** Texto curto para o cabeçalho do chat: quem respondeu, ou quem vai responder. */
export function providerLabel() {
  if (lastUsedProvider?.id === 'proxy') return lastUsedProvider.label
  if (lastUsedProvider) return `${lastUsedProvider.label} · ${lastUsedProvider.chatModel}`
  if (usesProxy) return 'IA online · servidor'
  const ready = PROVIDERS.find(p => import.meta.env[p.apiKeyEnv])
  return ready ? `${ready.label} · pronto` : 'Modo local · sem chave'
}
export function lastProvider() { return lastUsedProvider }

// Cache de chat (24h, hash pergunta + contexto)
const CACHE_KEY = 'ai.chat.cache'
const CACHE_TTL = 24 * 60 * 60 * 1000

function cacheKey(message, contextSummary) {
  // O contexto inteiro entra na chave: boleto novo muda a resposta.
  const s = `${message}|${contextSummary}`
  let h = 0
  for (let i = 0; i < s.length; i++) h = Math.imul(31, h) + s.charCodeAt(i) | 0
  return String(h >>> 0)
}

export function getCachedAnswer(message, contextSummary) {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const store = JSON.parse(raw)
    const k = cacheKey(message, contextSummary)
    const entry = store[k]
    if (!entry) return null
    if (Date.now() - entry.ts > CACHE_TTL) return null
    return { text: entry.text, sources: entry.sources || [], provider: entry.provider }
  } catch { return null }
}

export function setCachedAnswer(message, contextSummary, answer, provider) {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const store = raw ? JSON.parse(raw) : {}
    const k = cacheKey(message, contextSummary)
    store[k] = { text: answer.text, sources: answer.sources || [], provider, ts: Date.now() }
    localStorage.setItem(CACHE_KEY, JSON.stringify(store))
  } catch {/* empty */}}

// Cooldown persistente por provedor (diário até meia-noite + 60s transitório)
const COOLDOWN_KEY = 'ai.provider.cooldown'

function readCooldown() {
  try { return JSON.parse(localStorage.getItem(COOLDOWN_KEY) || '{}') } catch { return {} }
}
function writeCooldown(o) { try { localStorage.setItem(COOLDOWN_KEY, JSON.stringify(o)) } catch {/* empty */} }

function midnightToday() {
  const d = new Date()
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

export function isProviderAvailable(id) {
  const cd = readCooldown()
  const entry = cd[id]
  if (!entry) return true
  if (entry.until && Date.now() < entry.until) return false
  if (entry.dailyUntil && Date.now() < entry.dailyUntil) return false
  return true
}

export function markProviderExhausted(id, isDaily) {
  const cd = readCooldown()
  const now = Date.now()
  if (isDaily) {
    cd[id] = { dailyUntil: midnightToday() }
  } else {
    cd[id] = { until: now + 60_000 }
  }
  writeCooldown(cd)
}

export function getNextProvider(requireVision) {
  for (const p of PROVIDERS) {
    if (requireVision && !p.vision) continue
    if (!import.meta.env[p.apiKeyEnv]) continue
    if (isProviderAvailable(p.id)) return p
  }
  return null
}

// Prompt de extração de OCR
const EXTRACTION_PROMPT = `Leia este documento financeiro brasileiro (boleto, fatura, comprovante ou nota) e extraia os campos.
Hoje é ${new Date().toISOString().slice(0,10)}.
Se o documento trouxer vencimento sem ano, assuma o ano corrente e, se a data já passou mais de 6 meses, o próximo ano.
Categorias permitidas: Moradia, Alimentação, Transporte, Saúde, Lazer, Cartão de Crédito, Despesas Extras.
Se algum campo estiver ilegível, deixe de fora e explique em "notes". Nunca invente valor.
Responda APENAS com JSON válido.`

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result)
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('Não consegui ler o arquivo.'))
    reader.readAsDataURL(file)
  })
}

export const OCR_MAX_SIDE = 1800

async function shrinkForOcr(file) {
  const type = file?.type || ''
  if (/^image\//.test(type) && typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, OCR_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
      if (scale < 1 || type !== 'image/jpeg' || file.size > 1_500_000) {
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(bitmap.width * scale)
        canvas.height = Math.round(bitmap.height * scale)
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const url = canvas.toDataURL('image/jpeg', 0.85)
        return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' }
      }
    } catch {
      // formato que o navegador não abre (ex.: HEIC em alguns Android): manda como veio
    }
  }
  return { data: await fileToBase64(file), mimeType: type || 'image/jpeg' }
}

function parseLenientJSON(text) {
  const cleaned = text.replace(/^```(?:json)?\n?/i, '').replace(/```$/, '').trim()
  try { return JSON.parse(cleaned) } catch {
    const match = cleaned.match(/\{[\s\S]*\}/)
    if (match) return JSON.parse(match[0])
    throw new Error('A IA não devolveu JSON legível.')
  }
}

async function tryVisionProvider(provider, base64, mimeType, prompt = EXTRACTION_PROMPT) {
  const key = import.meta.env[provider.apiKeyEnv]
  const res = await fetch(`${provider.baseURL}chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: provider.visionModel,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }
        ]
      }],
      temperature: 0.1,
      max_tokens: 1024,
    }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    const retryAfter = res.headers.get('retry-after')
    const isDaily = res.status === 402 || res.status === 403 || (res.status === 429 && retryAfter && Number(retryAfter) > 300)
    throw { status: res.status, isDaily }
  }
  const data = await res.json()
  return parseLenientJSON(data.choices?.[0]?.message?.content || '')
}

// Com conta (Firebase), o servidor só atende quem manda o token da sessão.
async function proxyHeaders() {
  const headers = { 'Content-Type': 'application/json' }
  const token = await idToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

// OCR via proxy serverless (action "extract"); o servidor devolve o JSON já parseado.
async function tryProxyVision(base64, mimeType, mode) {
  const res = await fetch(proxyUrl, {
    method: 'POST',
    headers: await proxyHeaders(),
    body: JSON.stringify({ action: 'extract', base64, mimeType, ...(mode ? { mode } : {}) }),
    signal: AbortSignal.timeout(45_000),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const results = Array.isArray(body?.attempts) ? body.attempts.map(a => String(a?.result ?? '')) : []
    const limits = results.filter(r => /http_429/.test(r))
    throw {
      status: res.status,
      rateLimited: body?.error === 'rate_limited',
      // Cota do dia acabou em todos os que responderam 429: esperar 1 minuto não adianta.
      daily: limits.length > 0 && limits.every(r => /:(TPD|RPD)\b/.test(r)),
    }
  }
  const data = await res.json()
  if (!data || typeof data !== 'object' || data.error) throw { status: res.status }
  return data
}

const DAILY_LIMIT_MSG = 'A IA gratuita atingiu o limite de hoje. Amanhã ela volta; por enquanto, cadastre pelo botão Novo boleto.'
export const RATE_WAIT_S = 60
const RATE_RETRIES = 2

/**
 * Leitura de foto no servidor. Com `onWait`, espera sozinha o limite por minuto
 * e tenta de novo (avisa a tela com os segundos), em vez de devolver o erro.
 */
async function proxyVisionPatient(base64, mimeType, mode, onWait) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await tryProxyVision(base64, mimeType, mode)
    } catch (err) {
      if (!onWait || !err?.rateLimited || err.daily || attempt >= RATE_RETRIES) throw err
      onWait(RATE_WAIT_S)
      await new Promise(resolve => setTimeout(resolve, RATE_WAIT_S * 1000))
      onWait(0)
    }
  }
}

const RATE_LIMIT_MSG = 'Muitas fotos em pouco tempo: a IA gratuita pede uma pausa. Espere 1 minuto e mande de novo (ou digite os campos).'

// extractFromImage: proxy (se configurado) → provedores com visão → erro amigável.
export async function extractFromImage(file, { onWait } = {}) {
  if (!isAiEnabled) {
    throw new Error('OCR indisponível: nenhuma chave de IA configurada. Digite o valor e vencimento manualmente.')
  }
  // Foto do celular (12 a 48 MP) vira JPEG de até 1800px: lê igual, gasta
  // bem menos da cota por minuto da IA e sobe mais rápido no 4G.
  const { data, mimeType } = await shrinkForOcr(file)

  let rateLimited = false
  let daily = false
  if (usesProxy) {
    try {
      const parsed = await proxyVisionPatient(data, mimeType, undefined, onWait)
      lastUsedProvider = PROXY_PROVIDER
      return parsed
    } catch (err) {
      rateLimited = Boolean(err?.rateLimited)
      daily = Boolean(err?.daily)
      // proxy falhou: tenta chaves diretas, se houver
    }
  }

  for (const provider of PROVIDERS) {
    if (!provider.vision) continue
    if (!import.meta.env[provider.apiKeyEnv]) continue
    if (!isProviderAvailable(provider.id)) continue
    try {
      const parsed = await tryVisionProvider(provider, data, mimeType)
      lastUsedProvider = provider
      return parsed
    } catch (err) {
      const known = err?.status && RETRYABLE_STATUS.includes(err.status)
      markProviderExhausted(provider.id, known ? err.isDaily : false)
    }
  }
  throw new Error(daily ? DAILY_LIMIT_MSG : rateLimited ? RATE_LIMIT_MSG : 'OCR indisponível agora (sem conexão ou a IA fora do ar). Digite o valor e vencimento manualmente.')
}

const RECEIPT_PROMPT = `Este é um comprovante de pagamento brasileiro (Pix, boleto pago, transferência).
Extraia o valor EFETIVAMENTE PAGO (com juros e multa, se houver), não o valor original do documento.
Responda APENAS com JSON: {"isReceipt": true|false, "amount", "paidAt":"AAAA-MM-DD", "payee", "notes"}.
"isReceipt" só é true se a imagem mostra um pagamento JÁ FEITO; boleto a pagar, nota, foto qualquer ou agendamento é false. "payee" é quem recebeu.
Se não for um comprovante ou o valor estiver ilegível, deixe "amount" de fora e explique em "notes". Nunca invente valor.`

/**
 * Lê o valor pago num comprovante (foto já comprimida, data URL).
 * Devolve { isReceipt, amount, paidAt, payee, notes } ou lança se a IA não respondeu.
 */
export async function readReceipt(dataUrl, { onWait } = {}) {
  if (!isAiEnabled) throw new Error('Leitura do comprovante indisponível.')
  const text = String(dataUrl || '')
  const base64 = text.slice(text.indexOf(',') + 1)
  const mimeType = /^data:(image\/[a-z0-9.+-]+);/i.exec(text)?.[1] || 'image/jpeg'

  if (usesProxy) {
    try {
      return await proxyVisionPatient(base64, mimeType, 'receipt', onWait)
    } catch {
      // tenta chaves diretas, se houver
    }
  }
  for (const provider of PROVIDERS) {
    if (!provider.vision || !import.meta.env[provider.apiKeyEnv] || !isProviderAvailable(provider.id)) continue
    try {
      return await tryVisionProvider(provider, base64, mimeType, RECEIPT_PROMPT)
    } catch (err) {
      const known = err?.status && RETRYABLE_STATUS.includes(err.status)
      markProviderExhausted(provider.id, known ? err.isDaily : false)
    }
  }
  throw new Error('Não consegui ler o comprovante agora.')
}

// SYSTEM INSTRUCTION para o Secretário
const SYSTEM_INSTRUCTION = `Você é o Clézio, secretário financeiro pessoal do usuário.
Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
Você não salva, altera nem apaga nada: nunca diga que lançou, cadastrou ou agendou; o app monta a ficha sozinho a partir da frase.
Nunca exija formato exato nem corrija o jeito que a pessoa fala: entenda frases livres ("gastei 150 no mercado", "50 gasolina", "o James me deve 80", "estou devendo 200 pro Carlos").
Sem data na frase, a data é hoje; não peça a data. Se faltar só o valor, pergunte apenas "Quanto foi?".
Nunca peça senha, número de cartão, CVV ou token de acesso.`

function buildMessages(message, contextText, history) {
  return [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    { role: 'user', content: `Contexto financeiro (JSON):\n${contextText}` },
    { role: 'assistant', content: 'Contexto recebido. Pode perguntar.' },
    ...history.slice(-8).map(e => ({ role: e.role === 'assistant' ? 'assistant' : 'user', content: e.text })),
    { role: 'user', content: message },
  ]
}

// tryProvider para askSecretary - usa o baseURL do provedor
async function tryProvider(provider, messages) {
  const key = import.meta.env[provider.apiKeyEnv]
  const res = await fetch(`${provider.baseURL}chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: provider.chatModel,
      messages,
      temperature: 0.4,
      max_tokens: 1024,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    const retryAfter = res.headers.get('retry-after')
    const isDaily = res.status === 402 || res.status === 403 || (res.status === 429 && retryAfter && Number(retryAfter) > 300)
    throw { status: res.status, isDaily, retryAfter }
  }
  const data = await res.json()
  return data.choices?.[0]?.message?.content || ''
}

// Chat via proxy serverless: a chave vive só no servidor.
async function tryProxy(history, message, contextText) {
  const res = await fetch(proxyUrl, {
    method: 'POST',
    headers: await proxyHeaders(),
    body: JSON.stringify({
      action: 'chat',
      message,
      contextText,
      history: history.slice(-8).map(e => ({ role: e.role, text: e.text })),
    }),
    signal: AbortSignal.timeout(25_000),
  })
  if (!res.ok) throw { status: res.status }
  const data = await res.json()
  return { text: data.text || '', sources: data.sources || [], via: data.provider || null }
}

const LOCAL_PREFIX = 'Não consegui falar com a IA agora. Respondo com os seus dados:\n\n'
const LOCAL_GENERIC = 'Não consegui falar com a IA agora. Tente de novo em instantes ou pergunte sobre gastos, boletos ou cartões do mês.'

// Resposta do modo local. `localFallback` vem de quem chama (Assistant.jsx),
// porque só ele tem snapshot/buckets/state para o localAnswer.
function localReply(localFallback, { prefix = true } = {}) {
  lastUsedProvider = null
  let text = ''
  try { text = typeof localFallback === 'function' ? String(localFallback() || '') : '' } catch { text = '' }
  if (!text) return { text: LOCAL_GENERIC, sources: [], provider: null, local: true }
  return { text: prefix ? LOCAL_PREFIX + text : text, sources: [], provider: null, local: true }
}

// askSecretary: cache → proxy (se configurado) → cadeia de provedores → modo local.
// Nunca lança por falha de IA: no pior caso devolve a resposta local.
export async function askSecretary({ history = [], message, contextText, localFallback } = {}) {
  if (!isAiEnabled) return localReply(localFallback, { prefix: false })

  const cached = getCachedAnswer(message, contextText)
  if (cached) {
    lastUsedProvider = cached.provider
    return { text: cached.text, sources: cached.sources, provider: cached.provider }
  }

  if (usesProxy) {
    try {
      const { via, ...answer } = await tryProxy(history, message, contextText)
      if (answer.text) {
        const provider = via
          ? { ...PROXY_PROVIDER, label: `${PROVIDER_NAMES[via] ?? via} · via servidor` }
          : PROXY_PROVIDER
        lastUsedProvider = provider
        setCachedAnswer(message, contextText, answer, provider)
        return { ...answer, provider }
      }
    } catch {
      // proxy fora do ar, timeout ou resposta inválida: segue a cadeia
    }
    // proxy falhou: tenta chaves diretas (se houver) e depois o modo local
  }

  const messages = buildMessages(message, contextText, history)
  for (const provider of PROVIDERS) {
    if (!import.meta.env[provider.apiKeyEnv]) continue
    if (!isProviderAvailable(provider.id)) continue
    try {
      const text = await tryProvider(provider, messages)
      if (!text) continue
      lastUsedProvider = provider
      const answer = { text, sources: [] }
      setCachedAnswer(message, contextText, answer, provider)
      return { ...answer, provider }
    } catch (err) {
      // cota/erro HTTP conhecido: respeita o cooldown diário quando indicado;
      // rede, timeout ou JSON inválido: cooldown curto de 60s.
      const known = err?.status && RETRYABLE_STATUS.includes(err.status)
      markProviderExhausted(provider.id, known ? err.isDaily : false)
      continue
    }
  }

  // todos falharam (ou estão em cooldown)
  return localReply(localFallback)
}
