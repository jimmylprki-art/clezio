/* Service worker para alarmes fora da aba (dossiê 5.2).
 * Sem cache de arquivos de propósito: o app sempre carrega a versão mais nova.
 * Recebe os alarmes por push do servidor (tela desligada, app fechado).
 * Caminhos relativos ao escopo (o app roda em /clezio/ no GitHub Pages). */
const BASE = self.registration.scope;
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Clézio", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Clézio · Secretário de Bolso";
  const options = {
    body: data.body || "Você tem um boleto vencendo.",
    tag: data.tag || "clezio-bill",
    icon: new URL("icon-192.png", BASE).href,
    badge: new URL("icon-192.png", BASE).href,
    renotify: true,
    // Fica na tela até a pessoa tocar (Android/desktop; o iPhone segue o padrão dele).
    requireInteraction: true,
    data: data.url ? new URL(data.url, BASE).href : BASE,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data || BASE;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    }),
  );
});
