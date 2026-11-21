# Dossiê Clézio — competitivo, WhatsApp e auditoria do que já existe

> **Data:** 20/11/2026 · **Escopo:** subsídio para o Clézio · Secretário de Bolso.
> **Base:** sites oficiais dos concorrentes, documentação Meta/C7 e leitura do código em `src/`.
> **Como usar:** documento vivo. Atualize a seção 2 quando a Meta mudar preços/políticas e a seção 4 a cada mudança estrutural no app. As recomendações da seção 5 são priorizadas por risco, não por esforço.

---

## 1. Objetivo

O Clézio já tem uma base funcional sólida (regras financeiras, parser de linguagem natural, OCR, alarmes, persistência). O que falta para virar um "Pierre" não é começar do zero — é **conectar essa base a um canal conversacional real e fechar as lacunas de segurança/identidade** que hoje impedem publicação.

Este dossiê responde a três perguntas:

1. O que os concorrentes fazem bem e mal? (seção 2)
2. Como a integração com WhatsApp funciona de verdade? (seção 3)
3. O que melhorar no que **já está pronto**? (seções 4 e 5)

---

## 2. Panorama competitivo

### 2.1 Prós e contras traduzidos em decisão de produto

| App | ✅ Copiar | ⚠️ Evitar / risco | Tradução para o Clézio |
|---|---|---|---|
| **Pierre** (referência) | Agentes especializados, 100+ instituições via OF, app+web+WhatsApp na mesma conta, botão "Confirmar" com janela curta | Cartão/CDB e plano Premium R$ 199 exigem licença financeira | Copiar o **modelo de agentes** e o **botão de confirmação**, não o balanço |
| **Financinha** | IA orientada a decisão ("cabe comprar?"), resumo diário, texto/áudio/print/PDF | Portal completo demais para começar; OF é o plano mais caro | O Clézio já tem os dados — falta a pergunta de decisão (item 5.3) |
| **Jota** | Pix e boleto dentro do chat, freemium com 4 bancos grátis | Transações exigem licença de instituição de pagamento | **Não fazer** no MVP. Manter o Clézio como leitura/organização |
| **ZapGastos** | WhatsApp em todos os planos, entrada barata, escada 3→5→10 bancos | Limite por nº de bancos gera atrito; IA rasa | Manter o chat sem paywall; precificar por recurso, não por número de conexão |
| **Dinzo** | Mascote dá personalidade; detecção de assinaturas tem valor percebido alto | Gamificação pode afastar público adulto; "ilimitado" é caro | `localAdvisor.js:55` **já detecta assinaturas** (Netflix, Spotify…) — explorar isso no painel |
| **Meu Assessor** | 6 agentes especializados, aceita planilha/PDF | Muita superfície; posicionamento ambíguo em Open Finance | Começar com **um** agente bem feito e dividir depois |
| **Remindoo** | PF/PJ separados, patrimônio, Price/SAC, whitelabel | Muitos SKUs; chat mais "registro" que conversa | Não multiplicar planos; manter escopo PF por enquanto |
| **Simão** | Nicho de dívidas muito claro e emocional | Nicho estreito; depende de tarifas do BC nem sempre publicadas | O Clézio já calcula juros/rotativo via regras próprias — comunicate melhor |
| **Mobills PRO** | App tradicional sólido | Chat **atrás de paywall** — trata WhatsApp como acessório | Erro a não repetir: WhatsApp é o canal principal |
| **Poupa.ai** | Barato, WhatsApp + Telegram, "traga seu Claude/ChatGPT" | OF não confirmado; depender da IA do usuário cria atrito | Manter o modo local próprio como diferencial de privacidade |

### 2.2 Padrões consolidados

**Copiar:** opt-in de baixo atrito · registro por áudio/foto · categorização automática · resumo diário · alertas contextuais · botões de confirmação com ID estável · conexão bancária sem senha · agente único antes de vários.

**Evitar:** paywall no WhatsApp · excesso de planos · promessa de transação sem licença · "ilimitado" sem lastro · vender IA de terceiro como própria.

### 2.3 O que o Clézio já tem que o mercado cobra

| Recurso competitivo | Situação no Clézio |
|---|---|
| Escada de alertas 10/7/1/0 dias que **só desliga na quitação** | ✅ pronta (`src/lib/alarm.js:21`) — diferencial real, hoje subutilizada |
| Parser "gastei 42,90 no mercado no nubank ontem" | ✅ pronto (`src/lib/localAdvisor.js:145`) — é exatamente o primitivo de ingestão do WhatsApp |
| OCR de boleto/fatura com schema rígido e tela de confirmação | ✅ pronto (`src/lib/gemini.js:94`) |
| Resumo financeiro aplicado antes de mandar para a IA | ✅ pronto (`src/lib/context.js:11`) — boa prática de privacidade |
| Termômetro 50/30/20 e otimizador de cartão auditável | ✅ prontos (`src/lib/finance.js:199`, `:335`) |
| Detecção de assinaturas | ✅ parcial (`src/lib/localAdvisor.js:55`) — detecta, mas não destaca no painel |
| Modo privacidade (desfoca valores) | ✅ pronto (`src/components/Preferences.jsx`) |
| **Canal WhatsApp** | ❌ ausente — o maior gap |
| **Identidade do usuário** | ❌ ausente |
| **Open Finance / importação de extrato** | ❌ ausente |

---

## 3. WhatsApp — arquitetura de referência

### 3.1 Dois caminhos

| | **Cloud API (oficial)** | **Baileys / Evolution API (não oficial)** |
|---|---|---|
| Como funciona | Meta App + WABA + número; `POST /{PHONE_NUMBER_ID}/messages`; webhook da Meta | WebSocket no WhatsApp Web (QR/pairing) ou REST multi-tenant da Evolution |
| Onboarding | Embedded Signup (use a versão atual; v2/v3 descontinuadas em 15/10/2026) | `POST /instance/create`, provider `WHATSAPP-BAILEYS` |
| Vantagens | Sem banimento, SLA, até 1.000 msg/s, Flows nativos | Sem custo por mensagem, sem template, protótipo em dias |
| Riscos | Burocracia, template precisa de aprovação, custo por mensagem | Banimento do número, sem SLA, quebra com mudança do WhatsApp, conformidade LGPD duvidosa |
| Uso recomendado | **Produção** | **Demo com número descartável, nunca dados reais** |

O On-Premises API **acabou**: última versão expirou em 23/10/2025. Só existe Cloud API (direto ou via BSP — Twilio, Infobip, Zenvia etc.).

### 3.2 Checklist técnico obrigatório

1. **Verificação do webhook:** responder ao `hub.challenge` validando `hub.verify_token`. Eventos chegam com `object: whatsapp_business_account` e `entry[].changes[].field: messages`.
2. **Idempotência:** a Meta reentrega eventos. Persistir `message.id` processado antes de agir.
3. **Janela de atendimento (24h CSW):** após mensagem do usuário, 24h para responder. Fora dela, **somente template aprovado**. Registrar o `timestamp` da última mensagem recebida.
4. **Opt-in e LGPD:** consentimento explícito, política de exclusão e retenção definida antes do primeiro contato.
5. **Botões/listas:** ler `interactive.type` = `button_reply` ou `list_reply`; usar `interactive.button_reply.id` (IDs estáveis: `confirmar_sim`, `cat_mercado`), nunca o texto do botão como chave.
6. **Mídia:** o `media_id` do webhook vale 7 dias; a URL retornada vale **5 minutos** e exige `Authorization: Bearer`. Baixar na hora → STT/OCR → confirmar → gravar.
7. **Fluxos:** formulários nativos úteis para revisar/confirmar dados; exigem business verification e qualidade alta de mensagens.
8. **Observabilidade:** status de entrega, fila de retry, log de falhas — IA é barata, mensagem entregue é o que custa.

### 3.3 Custos (planejamento)

- Desde **01/07/2025**: cobrança **por mensagem entregue** (business → usuário), por categoria e mercado; mensagens do usuário são grátis.
- Desde **01/10/2026**: *service* passa a cobrar após **1.000 mensagens grátis/mês por número**; *utility* dentro da CSW também passou a ser cobrada.
- Brasil: faturamento em **BRL** pela Facebook Brasil.
- Meta Business Agent, se usado: US$ 2,00 por 1M tokens (~20–25 mil tokens por mensagem).

**Implicação para o Clézio:** os alertas de boleto (item 5.2) são o caso de uso mais barato e mais valioso — curtos, esperados, e dentro da janela de conversa quando o usuário já interagiu.

---

## 4. Estado atual do Clézio (mapa ancorado)

| Capacidade | Onde está | Prontidão para WhatsApp |
|---|---|---|
| Regras puras (status, saldo, 50/30/20, cartão) | `src/lib/finance.js:59,103,159,199,335` | 🟢 Reutilizáveis no servidor sem mudança |
| Parser de frase + respostas locais | `src/lib/localAdvisor.js:59,145,198` | 🟢 Reutilizável como primeira camada de ingestão |
| Gemini (OCR + conversa com grounding) | `src/lib/gemini.js:94,128` | 🟡 Lógica boa, mas chave exposta no cliente (ver 5.1) |
| Contexto resumido para IA | `src/lib/context.js:11` | 🟢 Já evita vazar estado bruto |
| Motor de alarmes 10/7/1/0 | `src/lib/alarm.js:21` | 🟡 Regra pronta; transporte é browser-only |
| Tick de 30 s + bipe + Notification | `src/state/FinanceProvider.jsx:127-138` | 🔴 Não funciona com aba fechada |
| Estado único + ações | `src/state/FinanceProvider.jsx:30,153-256` | 🟡 Boa separação, mas acoplado ao React |
| Persistência local/Firestore | `src/lib/persistence.js:50,80,107` | 🔴 Documento global, sem auth (ver 5.1) |
| Testes unitários | `src/lib/__tests__/` (finance, format, localAdvisor) | 🟢 Base de testes para o compartilhado |
| Identidade / contas / conversa | — | 🔴 Inexiste |

---

## 5. Auditoria — o que melhorar no que já está pronto

### 5.1 P0 — Bloqueadores de publicação (fazer antes de qualquer deploy)

**A. Chave da Gemini está no bundle do navegador**
`src/lib/gemini.js:11` lê `import.meta.env.VITE_GEMINI_API_KEY`. Qualquer visitante consegue extrair a chave do JavaScript servido. Qualquer pessoa com a chave pode esgotar sua cota ou gerar custo.
→ **Ação:** criar um proxy serverless (Cloud Functions/Cloud Run) que guarde a chave apenas no ambiente do servidor; o cliente chama esse proxy. Adicionar limite de requisições por usuário e teto de gasto. Manter o modo local (`localAdvisor`) como fallback — ele já existe e é a melhor defesa.

**B. Firestore sem autenticação e com documento global**
`src/lib/persistence.js:31-32` grava tudo em `appState/main`; `README.md:129` confirma "sem autenticação". Com a config pública no bundle, qualquer pessoa que a tenha lê e sobrescreve **todo** o estado.
→ **Ação:** Firebase Auth (comece pelo provider de telefone — casa com WhatsApp); trocar para `users/{uid}/state/current`; regras exigindo `request.auth.uid == uid`. Rodar uma migração do documento antigo por uid.

**C. Concorrência por relógio de cliente**
`FinanceProvider.jsx:85` descarta snapshots com `updatedAt <= lastWrite`, e `persistence.js:112` grava `Date.now()` do navegador. Com web + WhatsApp escrevendo ao mesmo tempo, skew de relógio entre dispositivos causa perda silenciosa de escrita.
→ **Ação:** `FieldValue.serverTimestamp()` no servidor; para o canal WhatsApp, escrever sempre via backend, nunca direto do cliente.

**D. Nenhuma camada de consentimento/LGPD**
→ **Ação:** registrar opt-in com timestamp e origem (web/WhatsApp), política de retenção clara e comando de exclusão. É pré-requisito do próprio WhatsApp Business Platform.

### 5.2 P1 — Maior ganho de produto: transformar o alarme em mensagem

O Clézio já tem a escada 10/7/1/0 que os concorrentes vendem como diferencial — mas `alarm.js` só toca bipe e notificação com a aba aberta (`FinanceProvider.jsx:132`, `alarm.js:96`). É o recurso mais subutilizado do projeto.

→ **Ação:** extrair `alertsFor()` para uma Cloud Function agendada (a cada poucas horas), que consulta `users/{uid}` e envia a mensagem pelo Cloud API. O mesmo `alertsSent` de `initialState.js:47` continua servindo como idempotência. Resultado: o usuário recebe o aviso **sem abrir o app** — exatamente a promessa do Pierre e da Financinha, com código que já existe.

### 5.3 P1 — Reaproveitar o parser como camada de ingestão

`parseEntry()` (`localAdvisor.js:145`) já entende valor, categoria, cartão e data relativa em português. Isso é o coração do registro pelo WhatsApp.

→ **Ação:** mover `finance.js`, `format.js`, `localAdvisor.js` e `context.js` para um pacote compartilhado importado tanto pelo Vite quanto pelo worker do WhatsApp. No webhook: texto → `parseEntry`; áudio → STT (Gemini) → `parseEntry`; foto/PDF → `extractFromImage` → tela/botão de confirmação → `addExpense`. O `DraftCard` de `Assistant.jsx:336` já é o padrão de confirmação — portá-lo para `interactive.button_reply` com ID estável.

### 5.4 P1 — Estado conversacional e identidade

→ **Ação:** adicionar ao modelo de dados:
- `users/{uid}` com `phone` (E.164), `optIn`, `createdAt`;
- `conversations/{uid}/messages` com `messageId`, `role`, `text`, `timestamp` (para CSW e histórico);
- `pendingConfirmations/{uid}` com `draft`, `expiresAt` (substitui o `consumedAsks` em memória de `Assistant.jsx:35`, que não sobrevive a reload);
- `webhookEvents/{messageId}` para idempotência.

### 5.5 P1 — Falta a pergunta de decisão

Os concorrentes de topo não vendem "anotei seu gasto", vendem "cabe comprar?". O Clézio tem `monthSnapshot.billsRemaining` e `budgets` para responder isso.

→ **Ação:** criar `canIBuy(amount, snapshot, budgets)` em `finance.js`, com regra auditável (`saldo em aberto - compressor 50/30/20 - metas`), expor no painel e no chat. Teste unitário com limites.

### 5.6 P2 — Open Finance e contas

Maior gap competitivo. Hoje `state.cards[].bank` é só uma string; não existe conceito de conta/saldo bancário.

→ **Ação (ponte barata):** importação de OFX/CSV para conciliar lançamentos — já está em `README.md:136` como próximo passo e não exige registro na BACEN. Depois, avaliar pedido de participação no ecossistema Open Finance ou integração via agregador autorizado. Nunca pedir senha do banco.

### 5.7 P2 — Higiene e documentação

- **Arquivo espúrio na raiz:** ` ; test -f  && echo OK ?? echo MISSING; done` (0 bytes, nome começa com espaço) — resíduo de comando shell malformado. Remover.
- `package.json:12` define `verify = lint + test + build`, mas `README.md:25` diz "lint + build" — alinhar a doc.
- `README.md:133` sugere "testes unitários das regras puras" como próximo passo, mas `src/lib/__tests__/` já existe — atualizar.
- `README.md:121-129` lista limites conhecidos; a seção 5 deste dossiê deve substituí-la como fonte do roadmap.

---

## 6. Plano de execução

| Fase | Entrega | Critério de aceite |
|---|---|---|
| **0 — Segurança** | Proxy da Gemini, Auth, regras Firestore por uid, consentimento | Chave fora do bundle; dois usuários não veem dados um do outro |
| **1 — Alertas no WhatsApp** | Cloud Function com `alertsFor()` + Cloud API, número de teste, opt-in | Boleto 10/7/1/0 chega no WhatsApp com aba fechada; reentrega não duplica |
| **2 — Conversa** | Webhook + parser compartilhado + botões de confirmação + STT/OCR | "gastei 42,90 no mercado" gera lançamento após `confirmar_sim` |
| **3 — Decisão** | `canIBuy()` no painel e no chat, assinaturas em destaque | Resposta mostra a conta (saldo, metas, risco), não só opinião |
| **4 — Dados** | OFX/CSV → depois Open Finance | Importação concilia sem duplicar; senha do banco nunca solicitada |

**Sequência recomendada:** Fase 0 → 1 → 2 → 3 → 4. A Fase 1 entrega o maior valor percebido com o menor risco e reaproveita o código existente; a Fase 0 é pré-requisito não negociável para expor qualquer coisa publicamente.

---

## 7. Fontes e ressalvas

- **Concorrentes:** sites oficiais — financinha.com.br, jota.ai, zapgastos.com, dinzo.com.br, meuassessor.com, remindoo.com.br, simao.ai, mobills PRO, poupa.ai, ajuda.pierre.finance. Preços de nov/2026, com Black Friday em curso até 27–30/11.
- **WhatsApp:** Meta for Developers — pricing, updates-to-pricing, on-premises sunset, Flows, webhooks reference, media download, Embedded Signup. Context7 para Baileys e Evolution API.
- **Ressalva:** ranking anterior foi avaliação editorial de fontes públicas, não teste prático. Este dossiê não recomenda assinatura; ele extrai padrões para o produto próprio.
- **Interno:** `README.md`, `package.json`, `graphify-out/GRAPH_REPORT.md` (191 nós) e leitura direta dos arquivos citados.
