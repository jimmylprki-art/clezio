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

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <FinanceProvider>
      <App />
    </FinanceProvider>
  </StrictMode>,
);
