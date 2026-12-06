// Prima la rete (così il telefono riceve subito ogni nuova versione), poi la copia salvata se manca la connessione
// o se la rete non risponde entro 4 secondi.
const cacheName = 'easycart-shell-v9';
const files = ['./', './scanner.js', './offline.js', './receipt-parser.js', './shelf-label.js', './barcode-lookup.js', './shops.js', './scanner-guide.js', './ai-scan.js', './prices.js', './icon.png', './manifest.webmanifest'];
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = request.mode === 'navigate' ? './' : request;
    const network = fetch(request, {cache: 'no-cache'}).then(response => {
      if (response.ok) cache.put(key, response.clone());
      return response;
    });
    const slow = new Promise(resolve => setTimeout(resolve, 4000));
    try {
      const first = await Promise.race([network, slow]);
      if (first) return first;
      return (await cache.match(key)) || await network;
    } catch (e) {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
