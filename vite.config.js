import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Política de conteúdo (CSP) só no site publicado: o app roda apenas os próprios
 * scripts e só conversa com Firebase, o servidor do Clézio (Workers) e as IAs.
 * No `npm run dev` fica de fora porque o Vite injeta scripts inline.
 */
function contentSecurityPolicy(env) {
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN ? `https://${env.VITE_FIREBASE_AUTH_DOMAIN}` : "";
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.googleapis.com https://*.workers.dev https://api.groq.com https://openrouter.ai",
    `frame-src ${authDomain || "'none'"}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "clezio-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
      { tag: "meta", attrs: { name: "referrer", content: "strict-origin-when-cross-origin" }, injectTo: "head-prepend" },
    ],
  };
}

// Versão visível em Preferências: ajuda a saber se o celular já pegou a atualização.
const BUILD = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export default defineConfig(({ mode }) => ({
  base: "./",
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  plugins: [react(), tailwindcss(), contentSecurityPolicy(loadEnv(mode, process.cwd(), ""))],
  server: {
    port: 5173,
    open: false,
  },
}));
