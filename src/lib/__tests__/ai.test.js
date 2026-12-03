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