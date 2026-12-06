const cacheName = 'easycart-shell-v8';
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(['./', './scanner.js', './offline.js', './receipt-parser.js', './shelf-label.js', './barcode-lookup.js', './shops.js', './scanner-guide.js', './ai-scan.js','./icon.png', './manifest.webmanifest'])).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(event.request.mode === 'navigate' ? './' : event.request)) || fetch(event.request)));
});
