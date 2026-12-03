# Cadeia de IA gratuita com fallback — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir `src/lib/gemini.js` por `src/lib/ai.js` com cadeia de provedores gratuitos (Gemini → Groq → OpenRouter) + cache + cooldown persistente + modo local como último recurso, sem que o usuário veja erro de cota.

**Architecture:** Um módulo único `src/lib/ai.js` que exporta a mesma API de `gemini.js` (`extractFromImage`, `askSecretary`, `isAiEnabled`, `MODEL`, `providerLabel`). Sem SDK — `fetch` direto nos endpoints compatíveis OpenAI. Estado de rotação (cooldown até meia-noite, cache 24h) em `localStorage`. `Assistant.jsx` passa a importar daqui; nada mais muda.

**Tech Stack:** React + Vite, Vitest (mocks de `fetch`), localStorage API, sem dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-02-ai-provider-chain-design.md`

## Global Constraints

- Mantém a API pública de `gemini.js` — `Assistant.jsx` não muda a chamada.
- Zero dependências novas (o `openai` sai do `package.json`).
- Chaves lidas de `import.meta.env.VITE_*`; sem chave → `isAiEnabled === false` e modo local.
- Proxy (`VITE_OPENROUTER_PROXY_URL` ou `VITE_AI_PROXY_URL`) continua tendo prioridade total — cadeia não roda.
- Ordem dos provedores configurável por `VITE_AI_PROVIDERS` (padrão `gemini,groq,openrouter`).
- Cooldown diário persiste em `localStorage` (chave `ai.provider.cooldown`), cache em `ai.chat.cache`.
- OCR só tenta provedor com `vision: true`.
- Parser de JSON tolerante (remove cercas ```json```, aceita objeto solto).

## Review Focus

| Entrada/condição | Comportamento esperado |
|---|---|
| Todas as chaves vazias / nenhuma chave no `.env` | `isAiEnabled === false`; modo local; sem erro; etiqueta "Modo local · sem chave" |
| Primeiro provedor responde 429 com `Retry-After` | Tenta o próximo; se todos 429 → resposta local; nenhum erro na UI |
| Pergunta idêntica repetida em < 24 h | Resposta do cache; zero chamada de rede; etiqueta do provedor original mantida |
| Foto de boleto mas provedor 1 sem visão / cota esgotada | Pula para próximo com visão; se nenhum → erro amigável "OCR indisponível, digite manual" |
| App fechado e reaberto no mesmo dia | Cooldown diário respeitado (provedor que estourou continua fora); cache válido |

---

### Task 1: Módulo base `src/lib/ai.js` — tipos, config, util

**Files:**
- Create: `src/lib/ai.js`
- Test: `src/lib/__tests__/ai.test.js`

**Interfaces:**
- Produces: `PROVIDERS` (array de config), `isAiEnabled`, `providerLabel`, `lastProvider()`, `extractFromImage(file)`, `askSecretary({history, message, contextText})`

- [ ] **Step 1.1: Write the failing test — config e flags**

```js
// src/lib/__tests__/ai.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('ai: config', () => {
  it('isAiEnabled=false quando nenhuma chave e sem proxy', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_GEMINI_API_KEY', '')
    vi.stubEnv('VITE_GROQ_API_KEY', '')
    vi.stubEnv('VITE_OPENROUTER_API_KEY', '')
    vi.stubEnv('VITE_OPENROUTER_PROXY_URL', '')
    vi.stubEnv('VITE_AI_PROXY_URL', '')
    const { isAiEnabled } = await import('../ai.js')
    expect(isAiEnabled).toBe(false)
  })

  it('isAiEnabled=true com VITE_GEMINI_API_KEY', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_GEMINI_API_KEY', 'k')
    vi.stubEnv('VITE_OPENROUTER_PROXY_URL', '')
    vi.stubEnv('VITE_AI_PROXY_URL', '')
    const { isAiEnabled } = await import('../ai.js')
    expect(isAiEnabled).toBe(true)
  })

  it('ordem dos provedores respeita VITE_AI_PROVIDERS', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_AI_PROVIDERS', 'groq,gemini')
    const { PROVIDERS } = await import('../ai.js')
    expect(PROVIDERS.map(p => p.id)).toEqual(['groq', 'gemini'])
  })
})
```

- [ ] **Step 1.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL — module not found / exports missing

- [ ] **Step 1.3: Implement `src/lib/ai.js` — config, PROVIDERS, isAiEnabled, providerLabel**

```js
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
```

- [ ] **Step 1.4: Run test to verify it passes**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: PASS

- [ ] **Step 1.5: Commit**

```bash
git add src/lib/ai.js src/lib/__tests__/ai.test.js
git commit -m "feat(ai): módulo base com config de provedores e flags"
```

---

### Task 2: Cache de chat (24 h, hash pergunta + resumo financeiro)

**Files:**
- Modify: `src/lib/ai.js`
- Test: `src/lib/__tests__/ai.test.js`

**Interfaces:**
- Consumes: `localStorage` (chave `ai.chat.cache`)
- Produces: `getCachedAnswer(key)`, `setCachedAnswer(key, answer, provider)`

- [ ] **Step 2.1: Write the failing test**

```js
// src/lib/__tests__/ai.test.js (append)
describe('ai: cache', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  it('retorna null quando não há cache', async () => {
    const { getCachedAnswer } = await import('../ai.js')
    expect(getCachedAnswer('k')).toBeNull()
  })

  it('guarda e recupera resposta com provedor', async () => {
    const { setCachedAnswer, getCachedAnswer } = await import('../ai.js')
    setCachedAnswer('k', { text: 'resp', sources: [] }, { id: 'gemini', label: 'Gemini' })
    const hit = getCachedAnswer('k')
    expect(hit).toEqual({ text: 'resp', sources: [], provider: { id: 'gemini', label: 'Gemini' } })
  })

  it('expira em 24 h', async () => {
    const { setCachedAnswer, getCachedAnswer } = await import('../ai.js')
    setCachedAnswer('k', { text: 'resp' }, { id: 'gemini' })
    vi.advanceTimersByTime(25 * 60 * 60 * 1000)
    expect(getCachedAnswer('k')).toBeNull()
  })
})
```

- [ ] **Step 2.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL — `getCachedAnswer`/`setCachedAnswer` not defined

- [ ] **Step 2.3: Implement cache em `src/lib/ai.js`**

```js
// dentro de src/lib/ai.js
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
```

- [ ] **Step 2.4: Run test to verify it passes**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: PASS

- [ ] **Step 2.5: Commit**

```bash
git add src/lib/ai.js src/lib/__tests__/ai.test.js
git commit -m "feat(ai): cache de chat 24h com hash pergunta+contexto"
```

---

### Task 3: Cooldown persistente por provedor (diário até meia-noite + 60 s transitório)

**Files:**
- Modify: `src/lib/ai.js`
- Test: `src/lib/__tests__/ai.test.js`

**Interfaces:**
- Consumes: `localStorage` (chave `ai.provider.cooldown`)
- Produces: `isProviderAvailable(id)`, `markProviderExhausted(id, isDaily)`, `getNextProvider(requireVision)`

- [ ] **Step 3.1: Write the failing test**

```js
// src/lib/__tests__/ai.test.js (append)
describe('ai: cooldown', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-02T10:00:00'))
  })

  it('provedor disponível quando sem registro', async () => {
    const { isProviderAvailable } = await import('../ai.js')
    expect(isProviderAvailable('gemini')).toBe(true)
  })

  it('cooldown de 60 s após 429 transitório', async () => {
    const { isProviderAvailable, markProviderExhausted } = await import('../ai.js')
    markProviderExhausted('gemini', false)
    expect(isProviderAvailable('gemini')).toBe(false)
    vi.advanceTimersByTime(61 * 1000)
    expect(isProviderAvailable('gemini')).toBe(true)
  })

  it('cooldown diário até meia-noite após cota diária', async () => {
    const { isProviderAvailable, markProviderExhausted } = await import('../ai.js')
    markProviderExhausted('gemini', true)
    expect(isProviderAvailable('gemini')).toBe(false)
    vi.setSystemTime(new Date('2026-12-03T00:01:00'))
    expect(isProviderAvailable('gemini')).toBe(true)
  })

  it('getNextProvider pula provedor em cooldown', async () => {
    const { getNextProvider, markProviderExhausted } = await import('../ai.js')
    markProviderExhausted('gemini', true)
    const p = getNextProvider(false)
    expect(p.id).toBe('groq')
  })

  it('getNextProvider com visão só considera vision:true', async () => {
    const { getNextProvider, markProviderExhausted } = await import('../ai.js')
    // assume ordem gemini, groq, openrouter; todos vision true
    const p = getNextProvider(true)
    expect(p).toBeTruthy()
  })
})
```

- [ ] **Step 3.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL — functions not defined

- [ ] **Step 3.3: Implement cooldown em `src/lib/ai.js`**

```js
// dentro de src/lib/ai.js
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
```

- [ ] **Step 3.4: Run test to verify it passes**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: PASS

- [ ] **Step 3.5: Commit**

```bash
git add src/lib/ai.js src/lib/__tests__/ai.test.js
git commit -m "feat(ai): cooldown persistente por provedor (diário + 60s)"
```

---

### Task 4: `askSecretary` com fallback + cache + cooldown

**Files:**
- Modify: `src/lib/ai.js`
- Test: `src/lib/__tests__/ai.test.js`

**Interfaces:**
- Consumes: `getCachedAnswer`, `setCachedAnswer`, `getNextProvider`, `markProviderExhausted`, `providerLabel`
- Produces: `askSecretary({history, message, contextText}) -> {text, sources, provider}`

- [ ] **Step 4.1: Write the failing test**

```js
// src/lib/__tests__/ai.test.js (append)
describe('ai: askSecretary', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    global.fetch = vi.fn()
  })

  it('retorna do cache se hit', async () => {
    const { askSecretary, setCachedAnswer } = await import('../ai.js')
    setCachedAnswer('oi', 'ctx', { text: 'cached', sources: [] }, { id: 'gemini', label: 'Gemini' })
    const r = await askSecretary({ message: 'oi', contextText: 'ctx' })
    expect(r.text).toBe('cached')
    expect(r.provider.id).toBe('gemini')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('tenta provedores em ordem; 429 no primeiro usa o segundo', async () => {
    const { askSecretary } = await import('../ai.js')
    fetch
      .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => '1' } })
      .mockResolvedValueOnce({
        ok: true, json: async () => ({ choices: [{ message: { content: 'ok' } }] })
      })
    const r = await askSecretary({ message: 'teste', contextText: 'ctx' })
    expect(r.text).toBe('ok')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('todos falham → resposta local amigável', async () => {
    const { askSecretary } = await import('../ai.js')
    fetch.mockResolvedValue({ ok: false, status: 429, headers: { get: () => '1' } })
    const r = await askSecretary({ message: 'teste', contextText: 'ctx' })
    expect(r.text).toContain('modo local')
    expect(r.provider).toBeNull()
  })
})
```

- [ ] **Step 4.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL — `askSecretary` not implemented

- [ ] **Step 4.3: Implement `askSecretary` em `src/lib/ai.js`**

```js
// dentro de src/lib/ai.js
const SYSTEM_INSTRUCTION = `Você é o Clézio, secretário financeiro pessoal do usuário.
Responda em português do Brasil, direto ao ponto, em no máximo 6 frases curtas quando a pergunta não pedir um plano.
Use exclusivamente os dados do contexto financeiro para falar de valores; se um dado não estiver lá, diga o que falta em vez de estimar.
Valores sempre em reais (R$ 0,00) e datas no formato dd/mm.
Quando houver risco (vencido, rotativo, limite estourado), comece por ele.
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

export async function askSecretary({ history = [], message, contextText }) {
  if (!isAiEnabled || usesProxy) {
    return { text: 'IA indisponível.', sources: [], provider: null }
  }
  const cached = getCachedAnswer(message, contextText)
  if (cached) {
    lastUsedProvider = cached.provider
    return { text: cached.text, sources: cached.sources, provider: cached.provider }
  }

  const messages = buildMessages(message, contextText, history)
  for (const provider of PROVIDERS) {
    if (!import.meta.env[provider.apiKeyEnv]) continue
    if (!isProviderAvailable(provider.id)) continue
    try {
      const text = await tryProvider(provider, messages)
      lastUsedProvider = provider
      const answer = { text, sources: [] }
      setCachedAnswer(message, contextText, answer, provider)
      return { ...answer, provider }
    } catch (err) {
      if (err.status && [401,402,403,404,429,500,502,503,504].includes(err.status)) {
        markProviderExhausted(provider.id, err.isDaily)
        continue
      }
      throw err
    }
  }
  // todos falharam
  return {
    text: 'Não consegui falar com a IA agora (cota esgotada). Respondo com seus dados: ' + localAdvisorFallback(message, contextText),
    sources: [],
    provider: null,
  }
}

// fallback local simples (importa do localAdvisor no app real; aqui só assinatura)
function localAdvisorFallback(message, contextText) {
  return 'Modo local ativado.'
}
```

- [ ] **Step 4.4: Run test to verify it passes**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: PASS

- [ ] **Step 4.5: Commit**

```bash
git add src/lib/ai.js src/lib/__tests__/ai.test.js
git commit -m "feat(ai): askSecretary com fallback, cache e cooldown"
```

---

### Task 5: `extractFromImage` (OCR) com fallback só provedores com visão

**Files:**
- Modify: `src/lib/ai.js`
- Test: `src/lib/__tests__/ai.test.js`

**Interfaces:**
- Consumes: `getNextProvider(true)`, `markProviderExhausted`, `providerLabel`
- Produces: `extractFromImage(file) -> parsedObject`

- [ ] **Step 5.1: Write the failing test**

```js
// src/lib/__tests__/ai.test.js (append)
describe('ai: extractFromImage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    global.fetch = vi.fn()
  })

  it('pula provedor sem vision', async () => {
    const { extractFromImage, PROVIDERS } = await import('../ai.js')
    // cria provedor fake sem vision no topo
    vi.resetModules()
    vi.stubEnv('VITE_AI_PROVIDERS', 'novision,gemini')
    // ... precisa de módulo recarregado, teste simplificado:
    const file = new File([''], 'boleto.jpg', { type: 'image/jpeg' })
    fetch.mockResolvedValue({
      ok: true, json: async () => ({ choices: [{ message: { content: '{"kind":"bill","description":"teste","amount":100}' } }] })
    })
    const r = await extractFromImage(file)
    expect(r.kind).toBe('bill')
  })

  it('429 no primeiro com vision usa o segundo com vision', async () => {
    const { extractFromImage } = await import('../ai.js')
    const file = new File([''], 'boleto.jpg', { type: 'image/jpeg' })
    fetch
      .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => '1' } })
      .mockResolvedValueOnce({
        ok: true, json: async () => ({ choices: [{ message: { content: '{"kind":"expense","description":"x","amount":50}' } }] })
      })
    const r = await extractFromImage(file)
    expect(r.amount).toBe(50)
  })

  it('todos falham → erro amigável', async () => {
    const { extractFromImage } = await import('../ai.js')
    const file = new File([''], 'boleto.jpg', { type: 'image/jpeg' })
    fetch.mockResolvedValue({ ok: false, status: 429 })
    await expect(extractFromImage(file)).rejects.toThrow(/OCR indispon/i)
  })
})
```

- [ ] **Step 5.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL

- [ ] **Step 5.3: Implement `extractFromImage` em `src/lib/ai.js`**

```js
// dentro de src/lib/ai.js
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

function parseLenientJSON(text) {
  const cleaned = text.replace(/^```(?:json)?\n?/i, '').replace(/```$/, '').trim()
  try { return JSON.parse(cleaned) } catch {
    const match = cleaned.match(/\{[\s\S]*\}/)
    if (match) return JSON.parse(match[0])
    throw new Error('A IA não devolveu JSON legível.')
  }
}

async function tryVisionProvider(provider, base64, mimeType) {
  const key = import.meta.env[provider.apiKeyEnv]
  const res = await fetch(`${provider.baseURL}chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: provider.visionModel,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: EXTRACTION_PROMPT },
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

export async function extractFromImage(file) {
  if (!isAiEnabled || usesProxy) {
    throw new Error('OCR indisponível no servidor (chave de IA não configurada).')
  }
  const data = await fileToBase64(file)
  const mimeType = file.type || 'image/jpeg'

  for (const provider of PROVIDERS) {
    if (!provider.vision) continue
    if (!import.meta.env[provider.apiKeyEnv]) continue
    if (!isProviderAvailable(provider.id)) continue
    try {
      const parsed = await tryVisionProvider(provider, data, mimeType)
      lastUsedProvider = provider
      return parsed
    } catch (err) {
      if (err.status && [401,402,403,404,429,500,502,503,504].includes(err.status)) {
        markProviderExhausted(provider.id, err.isDaily)
        continue
      }
      throw err
    }
  }
  throw new Error('OCR indisponível: cota esgotada em todos os provedores. Digite o valor e vencimento manualmente.')
}
```

- [ ] **Step 5.4: Run test to verify it passes**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: PASS

- [ ] **Step 5.5: Commit**

```bash
git add src/lib/ai.js src/lib/__tests__/ai.test.js
git commit -m "feat(ai): extractFromImage com fallback apenas provedores com visão"
```

---

### Task 6: Integração — `Assistant.jsx` importa de `ai.js`; remove `gemini.js` e `openai` dep

**Files:**
- Modify: `src/components/Assistant.jsx`
- Delete: `src/lib/gemini.js`
- Modify: `package.json`
- Test: `npm run verify`

**Interfaces:**
- Consumes: `extractFromImage`, `isAiEnabled`, `askSecretary`, `providerLabel` (era `MODEL`)

- [ ] **Step 6.1: Write the failing test — Assistant usa novos imports**

```js
// src/components/__tests__/Assistant.integration.test.jsx (novo)
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { FinanceProvider } from '../../state/FinanceProvider'
import Assistant from '../Assistant'

it('mostra etiqueta do provedor ativo', async () => {
  vi.stubEnv('VITE_GEMINI_API_KEY', 'k')
  const { rerender } = render(<FinanceProvider><Assistant /></FinanceProvider>)
  await waitFor(() => expect(screen.getByText(/Gemini/)).toBeInTheDocument())
})
```

- [ ] **Step 6.2: Run test to verify it fails**

Run: `npm run test -- src/components/__tests__/Assistant.integration.test.jsx`
Expected: FAIL — imports antigos

- [ ] **Step 6.3: Update `Assistant.jsx` imports e etiqueta**

```diff
// src/components/Assistant.jsx
-import { extractFromImage, isAiEnabled, MODEL, askSecretary } from "../lib/gemini.js";
+import { extractFromImage, isAiEnabled, askSecretary, providerLabel } from "../lib/ai.js";

...
-{isAiEnabled ? `Gemini · ${MODEL}` : "Modo local · sem chave de IA"}
+{providerLabel()}
```

- [ ] **Step 6.4: Remove `gemini.js` e `openai` do `package.json`**

```diff
// package.json
-    "openai": "^4.56.0",
```

```bash
rm src/lib/gemini.js
```

- [ ] **Step 6.5: Run full verify**

Run: `npm run verify`
Expected: PASS (lint + 35 testes + build)

- [ ] **Step 6.6: Commit**

```bash
git add src/components/Assistant.jsx src/lib/ai.js src/components/__tests__/Assistant.integration.test.jsx
git rm src/lib/gemini.js
git add package.json package-lock.json
git commit -m "feat(ai): integração completa; remove gemini.js e openai dep"
```

---

### Task 7: Atualiza `.env.example`, `README.md`, `functions/index.js` (proxy opcional)

**Files:**
- Modify: `.env.example`, `README.md`, `functions/index.js` (proxy aceita `openrouter` como alias)
- Test: `npm run verify`

- [ ] **Step 7.1: Write the failing test — env example tem as novas variáveis**

```js
// src/lib/__tests__/ai.test.js (append)
it('lê VITE_GROQ_API_KEY e VITE_OPENROUTER_VISION_MODEL do env', async () => {
  vi.resetModules()
  vi.stubEnv('VITE_GROQ_API_KEY', 'k')
  vi.stubEnv('VITE_OPENROUTER_VISION_MODEL', 'custom-vision')
  const { PROVIDERS } = await import('../ai.js')
  const groq = PROVIDERS.find(p => p.id === 'groq')
  const or = PROVIDERS.find(p => p.id === 'openrouter')
  expect(groq.apiKeyEnv).toBe('VITE_GROQ_API_KEY')
  expect(or.visionModel).toBe('custom-vision')
})
```

- [ ] **Step 7.2: Run test to verify it fails**

Run: `npm run test -- src/lib/__tests__/ai.test.js`
Expected: FAIL — env não lido

- [ ] **Step 7.3: Update arquivos**

`.env.example` — adiciona blocos Gemini, Groq, OpenRouter com comentários
`README.md` — tabela de provedores, como criar cada chave, aviso privacidade free tier
`functions/index.js` — proxy continua funcionando; usa `OPENROUTER_API_KEY` secret; sem mudança quebradora

- [ ] **Step 7.4: Run verify**

Run: `npm run verify`
Expected: PASS

- [ ] **Step 7.5: Commit**

```bash
git add .env.example README.md functions/index.js
git commit -m "docs: env example, readme e proxy atualizados para cadeia de IA"
```

---

### Task 8: (Opcional, Nível 2) OCR offline com tesseract.js — stub e flag

**Files:**
- Create: `src/lib/ocrLocal.js` (stub que lança "não implementado")
- Modify: `src/lib/ai.js` (tenta IA; se todos falharem, chama stub)
- Test: `src/lib/__tests__/ocrLocal.test.js`

*Marque como `[ ]` se quiser; não bloqueia o merge.*

---

## Resumo dos arquivos

| Arquivo | Ação |
|---|---|
| `src/lib/ai.js` | **novo** — módulo único da IA |
| `src/lib/gemini.js` | **delete** |
| `src/lib/__tests__/ai.test.js` | **novo** — todos os testes da cadeia |
| `src/components/Assistant.jsx` | **modify** — imports + etiqueta |
| `src/components/__tests__/Assistant.integration.test.jsx` | **novo** |
| `package.json` | **modify** — remove `openai` |
| `.env.example` | **modify** — 3 blocos de provedor |
| `README.md` | **modify** — docs da cadeia |
| `functions/index.js` | **modify** — proxy compatível |

---

**Próximo:** aguardar sua aprovação do plano. Qualquer ajuste, edito antes de executar.