/* Offline support: keeps the app shell, font and barcode library so the app opens without signal. */
const CACHE = 'household-v71';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
/* Home-screen icon: the page always links the same manifest address (the one the app was installed with),
   and this fills in the icons for the household's current main colour, so Android can update the installed icon. */
const ICON_OK = /^(lime|ocean|sunset|berry|lavender|gold|h\d{1,3}[vd])(_[vk])?$/;
async function iconNow() {
  try { if (self.cookieStore) { const c = await self.cookieStore.get('hticon'); if (c && ICON_OK.test(c.value)) return c.value; } } catch (x) {}
  try { const r = await caches.match('./__icon'); if (r) { const t = await r.text(); if (ICON_OK.test(t)) return t; } } catch (x) {}
  return 'lime';
}
async function manifestNow() {
  const n = await iconNow(), base = n.split('_')[0], url = './manifest-' + base + '.webmanifest';
  let res = await caches.match(url);
  if (!res) { try { res = await fetch(url); if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(url, c)); } } catch (x) {} }
  if (!res || !res.ok) return fetch('./manifest-lime.webmanifest');
  return new Response((await res.text()).split('icons/' + base + '-').join('icons/' + n + '-'), { headers: { 'content-type': 'application/manifest+json' } });
}
self.addEventListener('message', e => {
  const n = e.data && e.data.icon;
  if (typeof n === 'string' && ICON_OK.test(n)) e.waitUntil(caches.open(CACHE).then(c => c.put('./__icon', new Response(n))));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin && /\/manifest(-[a-z0-9]+)?\.webmanifest$/.test(u.pathname)) { e.respondWith(manifestNow()); return; }
  const ok = u.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net/.test(u.host);
  if (!ok || /\/version\.(txt|json)$/.test(u.pathname)) return;
  // pages: network first so updates arrive; everything else: cache first
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put('./index.html', c)); return res; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === 'opaque') { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); } return res; })));
});

// Household notifications: the server sends a short message when someone else changes something.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Kinly', {
    body: d.body || 'Something changed in your household.', icon: 'icon-192.png', tag: d.tag || 'hh', renotify: true, data: { url: './#home' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return clients.openWindow((e.notification.data && e.notification.data.url) || './');
  }));
});
