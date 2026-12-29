/* Singulator service worker (chooser, Flight, Racing): network first, cache as fallback.
 * Online players always get the live files; offline, the game runs from the last good copy. */
const CACHE = 'singulator-v14';
const SHELL = ['/', '/index.html', '/flight/', '/racing/', '/racing/vendor/three.min.js', '/img/flight.jpg', '/img/racing.jpg', '/manifest.webmanifest', '/vendor/three.min.js', '/shared/gfx.js', '/shared/ui.js', '/shared/net.js', '/vendor/peerjs.min.js', '/shared/ui.css', '/icons/icon-192.png', '/icons/icon-512.png', '/privacy.html'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n !== CACHE) await caches.delete(n);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com';
  if (url.origin !== self.location.origin && !fonts) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const fresh = await fetch(req);
      if (fresh && (fresh.status === 200 || fresh.type === 'opaque')) c.put(req, fresh.clone());
      return fresh;
    } catch (err) {
      const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') { const shell = await c.match('/index.html'); if (shell) return shell; }
      throw err;
    }
  })());
});
