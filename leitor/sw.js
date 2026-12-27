// Deixa o app abrir sem internet e recebe arquivos compartilhados por outros apps.
const V = 'gibiteca-__VERSAO__';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(['./', 'app.js', 'detector.js', 'detector.wasm', 'app.css', 'config.js', 'fontes.css', 'pdf.worker.js', 'unrar.wasm'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gibiteca-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), base = new URL(self.registration.scope);
  if (e.request.method === 'POST' && u.pathname === `${base.pathname}receber`) {
    e.respondWith((async () => {
      const c = await caches.open('recebidos'); let n = 0;
      for (const f of (await e.request.formData()).getAll('arquivos')) await c.put(`${base.pathname}recebido-${n++}`, new Response(f, { headers: { 'x-nome': encodeURIComponent(f.name) } }));
      return Response.redirect(`${base.pathname}?recebido=1`, 303);
    })()); return;
  }
  if (e.request.method !== 'GET' || u.origin !== base.origin) return;
  const doApp = u.pathname.startsWith(base.pathname), capa = u.pathname.includes('/capas/');
  if (!doApp && !capa) return;
  e.respondWith((async () => {
    const c = await caches.open(capa ? 'capas' : V);
    if (capa) { const g = await c.match(e.request); if (g) return g; }
    try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch (x) { const g = await c.match(e.request, { ignoreSearch: true }); if (g) return g; throw x; }
  })());
});
