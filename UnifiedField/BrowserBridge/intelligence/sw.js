const CACHE = 'heavenzfire-browser-intelligence-v1';
const ASSETS = ['./', './index.html', './styles.css', './core.js', './hub.js', './ui.js'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('heavenzfire-browser-intelligence-') && key !== CACHE)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.includes('/api/')) return;
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then(response => {
        if (response.ok) return caches.open(CACHE).then(cache => cache.put(request, response.clone()));
      }).catch(() => {}));
      return cached;
    }
    const response = await fetch(request);
    if (response.ok && url.pathname.includes('/intelligence/')) {
      const cache = await caches.open(CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});
