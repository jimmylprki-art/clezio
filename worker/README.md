# Clézio · IA gratuita (Cloudflare Worker)

Proxy entre o app e a IA. As chaves ficam só aqui (secrets do Cloudflare), nunca no site.
Tenta **Groq → Gemini → OpenRouter**; se todos falharem, o app responde no modo local.

Plano grátis do Cloudflare Workers: 100 mil requisições por dia, sem cartão.

## Publicar (uma vez)

No PowerShell, dentro da pasta do projeto:

```powershell
cd worker
npx wrangler login
npx wrangler secret put GROQ_API_KEY
npx wrangler deploy
```

- `wrangler login` abre o navegador para entrar na sua conta Cloudflare (crie uma grátis se não tiver).
- `secret put` pede para colar a chave. Groq grátis: https://console.groq.com/keys
  Opcional, como reserva: `GEMINI_API_KEY` (https://aistudio.google.com/apikey) e `OPENROUTER_API_KEY` (https://openrouter.ai/keys).
- `deploy` mostra a URL, algo como `https://clezio-ia.SEU-USUARIO.workers.dev`.

Depois, no GitHub (Settings → Secrets and variables → Actions), crie o secret
`VITE_AI_PROXY_URL` com essa URL e publique o site de novo (merge na main ou
re-run do "Deploy to GitHub Pages").

## Segurança
- Só aceita chamadas do site (`https://jimmylprki-art.github.io`) e de `localhost`.
  Outros domínios: variável `ALLOWED_ORIGINS` no `wrangler.toml`.
- Limite de 20 pedidos por minuto por IP (protege a cota grátis).
- Mensagem até 2.000 caracteres; imagem até ~4,5 MB.

## Privacidade
No plano grátis do Gemini, o Google pode usar o conteúdo para melhorar os produtos dele.
Por isso o Groq vem primeiro. Para não usar o Gemini, não cadastre `GEMINI_API_KEY`.

## Alarmes por push (tela desligada)

Uma vez só, dentro da pasta `worker`:

```powershell
node scripts/vapid-key.mjs | npx wrangler secret put VAPID_PRIVATE_JWK
npx wrangler deploy
```

O cron do `wrangler.toml` roda a cada minuto e envia os alarmes que chegaram
na hora. No app: Preferências → "Ativar alarmes neste aparelho" (no iPhone,
abra o Clézio pela Tela de Início).
