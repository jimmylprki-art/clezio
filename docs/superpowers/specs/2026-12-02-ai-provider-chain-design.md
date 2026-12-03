# Cadeia de IA gratuita com fallback — design

Data: 2026-12-02 · Status: aguardando aprovação

## Intenção

O app precisa de IA sem custo: conversa em pt-BR e leitura de foto de boleto.
Hoje depende de um único provedor (OpenRouter) e de uma única chave — quando a
cota estoura, a IA simplesmente para. O objetivo é que uma cota estourada em um
provedor não derrube a funcionalidade: o app tenta o próximo e, no fim, cai no
modo local, que já existe e funciona.

## Objetivos

- Zero custo: só camadas gratuitas, nenhuma exigindo cartão.
- OCR de boleto e chat funcionando mesmo quando um provedor responde 429/402.
- **Uso pessoal sem esbarrar em limite:** o usuário não deve ver erro de cota —
  o app responde com o que tem (local ou outro provedor) e segue funcionando.
- Nenhuma chave configurada → comportamento de hoje (modo local), sem erro.
- Saber, na tela, quem respondeu (Gemini, Groq, OpenRouter ou local).

## Não-objetivos

- Proxy serverless obrigatório (continua opcional, como está).
- Streaming de resposta, histórico persistente de conversa, fine-tuning.
- OCR melhor que o atual: a meta é continuidade, não qualidade nova.

## Restrições

- Os três provedores falam a API compatível com OpenAI (chat/completions), então
  um cliente só serve para todos.
- Chaves ficam no bundle do app (build nativo). Para uso pessoal é aceitável;
  se o APK for distribuído, o proxy é o caminho — fica registrado, não bloqueia.
- Free tier do Gemini usa o conteúdo para melhorar produtos (dado financeiro).
  Fica visível no README; a ordem pode ser trocada por env sem mexer em código.

## Abordagens consideradas

| # | Abordagem | Trade-off | Veredito |
|---|---|---|---|
| A | Cadeia com 3 provedores gratuitos | 3 contas; código de fallback | **escolhida** |
| B | Só Gemini free tier | melhor OCR, ponto único de falha | descartada: repete o problema atual |
| C | Só OpenRouter free | zero mudança, 50 req/dia, visão instável | descartada: cota baixa demais |

## Orçamento: por que o app deixa de "dar limite"

Não existe API gratuita sem limite. O que existe é **somar cotas** e **gastar
menos**: para uma pessoa, o resultado prático é não ver limite nenhum.

**1. Local primeiro.** A maior parte do uso não precisa de IA nenhuma: o
`localAdvisor` já responde com os próprios dados do usuário.

| Pergunta | Quem responde | Custo |
|---|---|---|
| "quanto gastei no mercado?", "posso comprar isso?" | local | 0 |
| "quais contas vencem essa semana?" | local | 0 |
| foto de boleto | visão (1 chamada) | 1 |
| pergunta aberta / plano / dúvida fora dos dados | cadeia | 1 |

**2. Cota somada.** As cotas diárias dos três provedores se somam: quando um
esgota, ele sai da rotação até o reset (meia-noite) e os outros continuam. O
contador fica no `localStorage`, então sobrevive a recarregar o app.

**3. Cache.** Pergunta repetida com o mesmo contexto sai do cache (24 h, hash
da pergunta + resumo financeiro). Repetir custa zero.

**4. Degradação silenciosa.** Cota esgotada em todos nunca vira erro na tela: a
resposta vem do modo local, com a etiqueta discreta "respondido no modo local".
O usuário perde sofisticação, não a função.

**5. OCR offline (nível 2, opcional).** Leitura da foto no próprio aparelho
(`tesseract.js`, ~alguns MB no APK) e extração de valor/vencimento por regex,
com a tela de confirmação que já existe. Aí nem o boleto consome cota. Custo:
bundle maior e qualidade pior em foto torta/escura — por isso a IA continua
como segunda tentativa.


## Desenho

**Módulo novo `src/lib/ai.js`** (substitui `gemini.js`; `Assistant.jsx` passa a
importar daqui). Sem SDK: chamadas `fetch` diretas ao endpoint compatível com
OpenAI de cada provedor — remove a dependência `openai` e deixa o teste trivial.

Ordem padrão (sobrescrevível por `VITE_AI_PROVIDERS`):

| Ordem | Provedor | Base URL | Chat | Visão (OCR) |
|---|---|---|---|---|
| 1 | Gemini | `generativelanguage.googleapis.com/v1beta/openai/` | `gemini-3.8-flash` | mesmo |
| 2 | Groq | `api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | `meta-llama/llama-4-scout-17b-16e-instruct` |
| 3 | OpenRouter | `openrouter.ai/api/v1` | `VITE_OPENROUTER_MODEL` | `VITE_OPENROUTER_VISION_MODEL` |

- **Fallback:** tenta em ordem; cai para o próximo em 401/402/403/404/429/5xx,
  erro de rede e timeout (20 s por tentativa). Erro 400 também cai, porque pode
  ser o modelo que não existe naquela conta.
- **Cooldown:** 429 transitório → 60 s de fora. Erro de cota diária → fora até a
  meia-noite local. O contador por provedor vive no `localStorage`, então a
  rotação sobrevive a fechar o app.
- **Cache:** resposta de chat guardada por 24 h sob o hash pergunta + resumo
  financeiro; pergunta repetida não gasta chamada.
- **Visão:** OCR só considera provedores marcados com `vision: true`.
- **JSON:** a resposta do OCR é lida com parser tolerante (remove cerca de
  código, aceita objeto solto) — não dependemos de `response_format`, que nem
  todo provedor gratuito honra.
- **Proxy:** se `VITE_OPENROUTER_PROXY_URL`/`VITE_AI_PROXY_URL` estiver definido,
  ele tem prioridade e a cadeia não é usada (comportamento atual preservado).
- **Estado para a UI:** `providerLabel` (nome do provedor ativo) e
  `lastProvider()`; `Assistant.jsx` mostra "Gemini · gemini-3.8-flash" em vez do
  texto fixo "Gemini · MODEL", e "Modo local · sem chave" quando não há chave.

**Env** (`.env` e `.env.example`):

```
VITE_AI_PROVIDERS=gemini,groq,openrouter
VITE_GEMINI_API_KEY=            VITE_GEMINI_MODEL=gemini-3.8-flash
VITE_GROQ_API_KEY=              VITE_GROQ_MODEL=llama-3.3-70b-versatile
                                VITE_GROQ_VISION_MODEL=meta-llama/llama-4-scout-17b-16e-instruct
VITE_OPENROUTER_API_KEY=        VITE_OPENROUTER_MODEL=...
                                VITE_OPENROUTER_VISION_MODEL=...
```

**Testes** (`src/lib/__tests__/ai.test.js`, `fetch` mockado): primeiro provedor
responde; 429 no primeiro usa o segundo; todos falham → mensagem única citando
os provedores; OCR pula provedor sem visão; parser de JSON tolerante; sem
nenhuma chave → `isAiEnabled === false`.

**Docs:** README ganha a tabela de provedores, como criar cada chave e o aviso
de privacidade do free tier.

## O que fica com o construtor

- Nomes exatos de modelo gratuito mudam com frequência: ficam em env, com
  padrão no código.
- Se a Groq mudar o modelo de visão, o teste de OCR continua válido porque o
  nome vem de env.
