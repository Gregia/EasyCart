const cacheName = 'easycart-shell-v3';
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(['./', './scanner.js', './offline.js', './icon.png', './manifest.webmanifest'])).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(event.request.mode === 'navigate' ? './' : event.request)) || fetch(event.request)));
});
