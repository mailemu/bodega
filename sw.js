// Mailemu Bodega · guarda la app en el aparato para que abra sin señal.
// Siempre intenta traer la versión nueva de internet; si no hay señal, usa la última guardada.
// Los datos (Supabase) no pasan por aquí: los maneja la app (lecturas guardadas y cola de registros).
const CACHE = 'bodega-app';

// Avisos al celular (función "avisos" de Supabase): llega { title, body, tag, url } y se muestra como notificación
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Bodega Mailemu', {
    body: d.body || '', tag: d.tag || 'bodega', renotify: true, data: { url: d.url || './' }, lang: 'es-CL',
  }));
});
// Al tocar el aviso: abre la app (o la trae al frente si ya estaba abierta)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    const w = ws.find((x) => x.url.startsWith(self.registration.scope));
    return w ? w.focus() : self.clients.openWindow(url);
  }));
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// La app avisa qué archivos usó al abrir (página, estilos, código, fuentes) para guardarlos todos
self.addEventListener('message', (e) => {
  const urls = (e.data && e.data.cachear) || [];
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => fetch(u).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null)))));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).hostname.endsWith('supabase.co')) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r
        || (req.mode === 'navigate' ? caches.match('./').then((x) => x || caches.match('./index.html')) : Response.error()))),
  );
});
