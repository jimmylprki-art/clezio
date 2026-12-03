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
    chatModel: import.meta.env.VITE_GROQ_MODEL || 'llama-3.3-70b-versatile',
    visionModel: import.meta.env.VITE_GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct',
    vision: true,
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

const proxyUrl = import.meta.env.VITE_OPENROUTER_PROXY_URL || import.meta.env.VITE_AI_PROXY_URL
export const usesProxy = Boolean(proxyUrl)

const hasAnyKey = PROVIDERS.some(p => import.meta.env[p.apiKeyEnv])
export const isAiEnabled = Boolean(hasAnyKey || proxyUrl)

export const MODEL = PROVIDERS[0]?.chatModel || 'gemini-3.8-flash'

let lastUsedProvider = null
export function providerLabel() {
  return lastUsedProvider ? `${lastUsedProvider.label} · ${lastUsedProvider.chatModel}` : 'Modo local · sem chave'
}
export function lastProvider() { return lastUsedProvider }

// Cache de chat (24h, hash pergunta + contexto)
const CACHE_KEY = 'ai.chat.cache'
const CACHE_TTL = 24 * 60 * 60 * 1000

function cacheKey(message, contextSummary) {
  const s = `${message}|${contextSummary}`.slice(0, 500)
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
  } catch {}
}

// Cooldown persistente por provedor (diário até meia-noite + 60s transitório)
const COOLDOWN_KEY = 'ai.provider.cooldown'

function readCooldown() {
  try { return JSON.parse(localStorage.getItem(COOLDOWN_KEY) || '{}') } catch { return {} }
}
function writeCooldown(o) { try { localStorage.setItem(COOLDOWN_KEY, JSON.stringify(o)) } catch {} }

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

// Placeholders para as funções que virão nas próximas tasks
export async function extractFromImage(file) {
  throw new Error('Não implementado')
}
export async function askSecretary({ history = [], message, contextText }) {
  throw new Error('Não implementado')
}