/* Voyage service worker — network-first shell cache (23 Dec 2026).
   Always tries network first so updates/deployments are never stale;
   cache only helps repeat/offline loads. API/Firebase requests bypass. */
const CACHE = 'voyage-shell-v20261223k';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'planner.js', 'voyage-boot.js', 'voyage-polish.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
});
