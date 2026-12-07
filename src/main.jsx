import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { FinanceProvider } from "./state/FinanceProvider.jsx";
import "./index.css";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    // Caminho relativo à base do app: no GitHub Pages ele fica em /clezio/,
    // e "/sw.js" dava 404 (o service worker nunca era registrado).
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* sem suporte a SW o app segue funcionando com alarmes na aba */
    });
  });
}

/*
 * Versão nova publicada: o app do iPhone (Tela de Início) fica aberto em
 * segundo plano por dias e não recarrega sozinho. Ao voltar para o app, ele
 * confere se o site mudou e recarrega na hora.
 */
async function reloadIfNewVersion() {
  try {
    const current = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute("src");
    if (!current) return;
    const html = await (await fetch(`${import.meta.env.BASE_URL}index.html`, { cache: "no-store" })).text();
    const latest = /src="([^"]*\/assets\/index-[^"]+\.js)"/.exec(html)?.[1];
    if (latest && !latest.endsWith(current.split("/").pop())) window.location.reload();
  } catch {
    /* sem internet: segue com a versão atual */
  }
}
if (import.meta.env.PROD) {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void reloadIfNewVersion();
  });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <FinanceProvider>
      <App />
    </FinanceProvider>
  </StrictMode>,
);
