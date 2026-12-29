// Keeps the screens (never any data) on the phone, so the app opens without internet. And shows the buzz.
const NAME = 'screens-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== NAME).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|hooks|connect|sw\.js)/.test(u.pathname)) return; // answers of the server are never kept
  const keep = async (key, r) => { if (r.ok) (await caches.open(NAME)).put(key, r.clone()); return r; };
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then((r) => (r.headers.get('content-type')?.includes('text/html') ? keep('/', r) : r)).catch(async () => (await caches.match('/')) ?? Response.error()));
  else if (u.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request).then((x) => keep(e.request, x))));
  else e.respondWith(fetch(e.request).then((r) => keep(e.request, r)).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
self.addEventListener('push', (e) => { let m = {}; try { m = e.data.json(); } catch { /* no words */ } e.waitUntil(self.registration.showNotification(m.title ?? 'FundRaiseo', { body: m.body ?? '', icon: '/icon-192.png', badge: '/icon-192.png', data: { page: String(m.page ?? '') } })); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); const to = '/' + String(e.notification.data?.page ?? '').replace(/^\/+/, ''); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (l) => { for (const c of l) if ('focus' in c) { await c.focus(); if ('navigate' in c) await c.navigate(to).catch(() => {}); return; } await self.clients.openWindow(to); })); });
