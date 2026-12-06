# Clézio · Secretário de Bolso

Assistente pessoal e controle financeiro inteligente — implementação do manifesto
`src/data/manifesto.json` (React + Tailwind + Lucide, Firestore opcional, Nemotron 3 Ultra via OpenRouter
para OCR/voz/pesquisa).

Mobile-first, sem backend obrigatório: sem configuração, o app roda inteiro no
navegador e persiste em `localStorage`. Com as chaves configuradas, sincroniza no
Firestore em tempo real e ganha leitura de boleto por foto e busca web.

> 📄 **Dossiê de produto:** [`docs/DOSSIE-CLEZIO.md`](docs/DOSSIE-CLEZIO.md) —
> panorama competitivo, arquitetura de integração com WhatsApp e auditoria
> priorizada (P0/P1/P2) do que já está pronto.

## Rodando

```bash
npm install
cp .env.example .env      # opcional: preencha o que for usar
npm run dev               # http://localhost:5173
```

| Script | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento com HMR |
| `npm run build` | build de produção em `dist/` |
| `npm run preview` | serve o build |
| `npm run lint` | ESLint (flat config, React Hooks v7) |
| `npm run verify` | `lint` + `test` + `build` - o gate antes de qualquer commit |
| `npm run cap:sync` | build + sincroniza com Android/iOS (Capacitor) |
| `npm run cap:android` | build + sync + abre no Android Studio |

## O que funciona hoje

**Visão Geral** — saldo em aberto do mês, pago, compras, faixa de alarmes,
termômetro 50/30/20 (pede a renda na primeira vez), cartões com uso do limite,
próximos vencimentos, últimos lançamentos, a pergunta "posso comprar?" com
resposta auditável e os quatro prompts do manifesto.

**Secretário IA** — conversa em pt-BR. Aceita texto, voz (Web Speech API) e foto.
Sem chave de IA, cai no **modo local**: um parser de frase ("gastei 42,90 no
mercado no nubank ontem") monta o lançamento e as perguntas do painel são
respondidas com os seus próprios números, sem rede.

**Boletos & Baixas** — baixa parcial ou total, status derivado do saldo, escada de
alarme (10 / 7 / 1 / 0 dias) que **só desliga quando o saldo zera**, filtros e
criação manual.

**Melhor Cartão** — simulador que ordena os cartões por limite disponível, uso
resultante e prazo até o fechamento, com a justificativa escrita.

**Categorias** — gasto classificado (compras + boletos pagos), subcategorias e
meta por categoria.

**Transversal** — modo privacidade (desfoca valores), seletor de mês, alarme com
bipe (Web Audio) e notificação do navegador, importação de extrato (OFX/CSV),
autenticação por telefone ou e-mail/senha (quando o Firebase está configurado) e persistência
local ou Firestore por usuário.

## Apps nativos (Android / iOS) — Capacitor

O app é empacotado com [Capacitor](https://capacitorjs.com): o build web (`dist/`)
vira um app nativo com WebView, acessando câmera, notificações e status bar
nativamente. Custo zero (plugins são open source).

```bash
npm run build
npx cap sync          # copia dist/ para android/ e (no Mac) ios/
npx cap open android  # abre no Android Studio
# no Mac: npx cap open ios  (abre no Xcode)
```

- **Android**: build do APK/AAB no Android Studio (Windows/Linux/Mac). Grátis.
- **iOS**: exige Mac com Xcode. Sideloading no próprio iPhone é grátis (provisioning
  de 7 dias); publicação na App Store exige Apple Developer (US$ 99/ano).
- Notificações de alarme usam `@capacitor/local-notifications` quando rodando
  nativo; no navegador, caem na Notification API.
- Câmera: o input de arquivo funciona no WebView; para usar a câmera nativa,
  troque `Assistant.jsx` para chamar `@capacitor/camera` (próximo passo).

## Deploy no GitHub Pages (grátis)

O repositório inclui um workflow (`.github/workflows/deploy.yml`) que faz
build e deploy automático a cada push na branch `main`/`master`.

1. Crie um repositório no GitHub e faça push do código.
2. No repositório: **Settings → Pages → Source: GitHub Actions**.
3. A cada push, o site é publicado em `https://<usuario>.github.io/<repo>/`.

O `vite.config.js` usa `base: "./"` para que os assets funcionem em qualquer
subcaminho.

## Configuração

Todas as variáveis são opcionais e lidas em tempo de build (`import.meta.env`).

| Variável | Efeito quando ausente |
|---|---|
| `VITE_AI_PROXY_URL` | chat e OCR usam a cadeia de chaves diretas; se não houver, modo local (aceita também `VITE_OPENROUTER_PROXY_URL` / `VITE_GEMINI_PROXY_URL`) |
| `VITE_GEMINI_API_KEY`, `VITE_GROQ_API_KEY`, `VITE_OPENROUTER_API_KEY` | o provedor é pulado na cadeia; sem nenhuma (e sem proxy), Secretário em modo local e OCR desativado (chaves diretas: apenas dev) |
| `VITE_*_MODEL`, `VITE_*_VISION_MODEL` | modelos padrão de cada provedor (veja `.env.example`) |
| `VITE_AI_PROVIDERS` | ordem padrão `gemini,groq,openrouter` |
| `VITE_FIREBASE_*` | persistência em `localStorage`, sem sincronização |

> **Firestore:** o app grava o estado inteiro em `appState/main`. Em produção,
> proteja o documento com regras (autenticação obrigatória) antes de publicar —
> a chave do Firebase no bundle é pública por natureza.

### IA gratuita online (Cloudflare Worker — recomendado)

Sem custo e sem cartão: veja [`worker/README.md`](worker/README.md). O Worker guarda as
chaves (Groq → Gemini → OpenRouter) e o site só recebe a URL em `VITE_AI_PROXY_URL`.

### Proxy no Firebase Functions (alternativa, exige plano Blaze)

A chave do OpenRouter não deve ir para o bundle. Use o proxy em `functions/`
(Firebase Functions v2):

```bash
cd functions && npm install
firebase functions:secrets:set OPENROUTER_API_KEY   # cola a chave quando pedido
firebase deploy --only functions:geminiProxy
```

Copie a URL retornada para `VITE_AI_PROXY_URL` no `.env`. Chat e OCR passam
pelo proxy; se ele falhar, o app tenta as chaves diretas (se houver) e, no chat,
cai no modo local com os seus números — nunca mostra erro de cota na tela. O proxy aplica rate
limit por IP e teto de tokens por requisição; para produção real, troque o
rate limit por um contador no Firestore/Redis e adicione autenticação do
usuário.

### WhatsApp (Cloud API, dossiê 3)

Webhook scaffold em `functions/webhook.js`. Deploy:
```bash
firebase functions:secrets:set WHATSAPP_TOKEN
firebase functions:secrets:set WHATSAPP_PHONE_NUMBER_ID
firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN
firebase deploy --only functions:webhook
```
Configure a URL resultante no painel da Meta como Callback URL do webhook
(verificação via `hub.challenge`). O webhook recebe texto e áudio (transcrito via Nemotron 3 Ultra), responde com botões
de confirmação (`confirm_*`/`cancel_*`) e grava o lançamento em
`users/{phone}/expenses` após a confirmação. Imagens/documentos são
reconhecidos mas o OCR por foto chega em breve.

## Estrutura

```
src/
  data/manifesto.json      manifesto original (fonte da verdade dos seeds)
  lib/
    format.js              moeda, datas locais, rótulos relativos
    finance.js             regras: status, saldo, 50/30/20, otimizador de cartão
    alarm.js               escada de alertas, bipe (Web Audio), notificações
    ai.js                  cadeia de IA (proxy → Gemini → Groq → OpenRouter → local): chat, OCR, cache, cooldown
    localAdvisor.js        parser de frase e respostas sem IA
    persistence.js         localStorage + Firestore (SDK por import dinâmico)
    context.js             resumo financeiro enviado à IA
    tabs.js, cx.js         navegação e classes condicionais
  state/
    initialState.js        seeds do manifesto + hidratação/versionamento
    FinanceProvider.jsx    estado único, persistência, alarmes, ações
    financeContext.js      contexto + hook
  components/              telas (Dashboard, Assistant, Bills, Cards, Categories)
  hooks/useSpeech.js       reconhecimento de voz
```

### Fluxo de estado

`FinanceProvider` guarda um objeto único (cartões, boletos, lançamentos,
preferências). Nenhum componente escreve no storage: toda mutação é uma ação
(`addExpense`, `payBill`, `addBill`, …) que atualiza o estado e deixa o efeito de
persistência gravar. Com Firestore, o documento é observado por `onSnapshot`; um
`updatedAt` numérico evita que um snapshot atrasado sobrescreva uma escrita local
recente.

## Regras de negócio (e por que estão assim)

- **Status do boleto é derivado**, nunca lido do JSON: `paidAmount` 0 → pendente,
  entre 0 e total → baixa parcial, igual ao total → quitado.
- **O alarme depende do saldo.** Cada etapa (10/7/1/0 dias) é registrada em
  `alertsSent` quando dispara; o boleto sai da faixa de alerta apenas na quitação.
  Se o app ficou dias fechado, as etapas perdidas entram juntas — uma vez, não a
  cada minuto.
- **O total por categoria não soma boleto cheio + compra do cartão**, o que
  duplicaria a fatura. Soma as compras e o valor **já pago** dos boletos.
- **Otimizador de cartão** usa três critérios explícitos, nesta ordem: cabe no
  limite disponível → menor utilização resultante → maior prazo até o fechamento.
  A interface mostra a ordem para a recomendação ser auditável.
- **As sementes de data são relativas a hoje** ("Hoje, 10:15" no manifesto vira o
  dia da primeira execução), porque o manifesto é uma demonstração.

## Diferenças em relação ao manifesto

| Manifesto | Implementado | Motivo |
|---|---|---|
| `gemini-2.5-flash-preview-09-2025` | `nvidia/nemotron-3-ultra-550b-a55b:free`, configurável | o preview citado não está mais disponível; 2.5-flash bloqueado para novas chaves; migrou para Nemotron 3 Ultra via OpenRouter |
| `status` gravado no JSON do boleto | derivado de `paidAmount` | evita estado inconsistente após baixa parcial |
| alarme "08:30" como horário fixo | verificação a cada 30 s com o app aberto | web app não agenda execução com a aba fechada |
| `date: "Hoje, 10:15"` | timestamp local ISO | ordenação e filtro por mês |

## Limites conhecidos

- **Alarme com a aba fechada** exige service worker + push (próxima fase). Hoje o
  bipe e a notificação só acontecem com o app aberto.
- **OCR depende da chave do OpenRouter.** Toda leitura cai numa tela de confirmação:
  valor e vencimento precisam ser conferidos por quem conhece o documento.
- **Reconhecimento de voz** não existe no Firefox; o botão do microfone fica
  desabilitado em vez de falhar em silêncio.
- Sem autenticação: em produção, use Firebase Auth e regras por usuário.

## Próximos passos sugeridos

1. Service worker com push para os alarmes fora da aba.
2. Firebase Auth + regras por `uid`.
3. Proxy do OpenRouter (Nemotron 3 Ultra) em produção (functions/) + rate limit real.
