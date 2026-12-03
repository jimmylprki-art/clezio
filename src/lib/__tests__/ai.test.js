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

describe('ai: cache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    global.localStorage = {
      store: {},
      getItem(key) { return this.store[key] || null },
      setItem(key, value) { this.store[key] = value },
      removeItem(key) { delete this.store[key] },
      clear() { this.store = {} },
    }
  })

  it('retorna null quando não há cache', async () => {
    const { getCachedAnswer } = await import('../ai.js')
    expect(getCachedAnswer('k', 'ctx')).toBeNull()
  })

  it('guarda e recupera resposta com provedor', async () => {
    const { setCachedAnswer, getCachedAnswer } = await import('../ai.js')
    setCachedAnswer('k', 'ctx', { text: 'resp', sources: [] }, { id: 'gemini', label: 'Gemini' })
    const hit = getCachedAnswer('k', 'ctx')
    expect(hit).toEqual({ text: 'resp', sources: [], provider: { id: 'gemini', label: 'Gemini' } })
  })

  it('expira em 24 h', async () => {
    const { setCachedAnswer, getCachedAnswer } = await import('../ai.js')
    setCachedAnswer('k', 'ctx', { text: 'resp' }, { id: 'gemini' })
    vi.advanceTimersByTime(25 * 60 * 60 * 1000)
    expect(getCachedAnswer('k', 'ctx')).toBeNull()
  })
})

describe('ai: cooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-02T10:00:00'))
    global.localStorage = {
      store: {},
      getItem(key) { return this.store[key] || null },
      setItem(key, value) { this.store[key] = value },
      removeItem(key) { delete this.store[key] },
      clear() { this.store = {} },
    }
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
    vi.resetModules()
    vi.stubEnv('VITE_GEMINI_API_KEY', 'k1')
    vi.stubEnv('VITE_GROQ_API_KEY', 'k2')
    vi.stubEnv('VITE_OPENROUTER_API_KEY', 'k3')
    const { getNextProvider, markProviderExhausted } = await import('../ai.js')
    markProviderExhausted('gemini', true)
    const p = getNextProvider(false)
    expect(p.id).toBe('groq')
  })

  it('getNextProvider com visão só considera vision:true', async () => {
    const { getNextProvider } = await import('../ai.js')
    const p = getNextProvider(true)
    expect(p).toBeTruthy()
  })
})

describe('ai: askSecretary', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    global.localStorage = {
      store: {},
      getItem(key) { return this.store[key] || null },
      setItem(key, value) { this.store[key] = value },
      removeItem(key) { delete this.store[key] },
      clear() { this.store = {} },
    }
    global.fetch = vi.fn()
    vi.stubEnv('VITE_GEMINI_API_KEY', 'k1')
    vi.stubEnv('VITE_GROQ_API_KEY', 'k2')
    vi.stubEnv('VITE_OPENROUTER_API_KEY', 'k3')
    vi.stubEnv('VITE_OPENROUTER_PROXY_URL', '')
    vi.stubEnv('VITE_AI_PROXY_URL', '')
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
    expect(r.text.toLowerCase()).toContain('modo local')
    expect(r.provider).toBeNull()
  })
})