/* Singulator service worker (chooser, Flight, Racing).
 * Each version keeps one complete, matching set of files, so an update can never leave a mix of old and new.
 * Online: pages come from the network, with the saved copy if it's slow or down. Offline: everything runs from the saved copy.
 * To release: change V here and every ?v= in the pages (node tools/check.mjs checks this). */
const V = '35', CACHE = 'singulator-v' + V, SLOW_MS = 4000;
const MUST = ['/', '/flight/', '/racing/', ...['shared/fonts.css', 'shared/safe.js', 'shared/gfx.js', 'shared/ui.js', 'shared/player.js', 'shared/net.js', 'shared/ui.css', 'vendor/three.min.js'].map(f => `/${f}?v=${V}`), '/vendor/peerjs.min.js'];
const NICE = ['/img/flight.jpg', '/img/racing.jpg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-64.png', '/privacy.html', ...['500', '600', '700', '700-i'].map(w => `/fonts/chakra-petch-${w}.woff2`)];
const fresh = u => new Request(u, { cache: 'reload' }), wait = ms => new Promise(r => setTimeout(r, ms));
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(MUST.map(fresh)); // if one is missing the update waits, and the last good version stays
  await Promise.all(NICE.map(u => c.add(fresh(u)).catch(() => {})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith('singulator') && n !== CACHE) await caches.delete(n);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url), page = req.mode === 'navigate';
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  const answer = (async () => {
    const c = await caches.open(CACHE), saved = await c.match(page ? url.pathname.replace(/index\.html$/, '') : req) || page && await c.match(url.pathname + '/');
    if (saved && url.search === '?v=' + V) return saved; // a numbered file never changes
    const net = fetch(req).then(r => {
      if (saved && r.status >= 500) return saved;
      if (r.status === 200 && !saved && !page) e.waitUntil(c.put(req, r.clone()).catch(() => {}));
      return r;
    });
    if (!saved) return net.catch(async err => (page && await c.match('/')) || Promise.reject(err));
    return Promise.race([net.catch(() => saved), wait(SLOW_MS).then(() => saved)]);
  })();
  e.respondWith(answer);
});
