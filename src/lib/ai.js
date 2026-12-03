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

// Placeholders para as funções que virão nas próximas tasks
export async function extractFromImage(file) {
  throw new Error('Não implementado')
}
export async function askSecretary({ history = [], message, contextText }) {
  throw new Error('Não implementado')
}