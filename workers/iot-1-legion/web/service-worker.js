/* Install only on a Zach-owned HTTPS origin. No analytics, remote imports or third-party fetches. */
"use strict";
const CACHE = "legion-shell-v1";
const SHELL = ["/", "/offline.html"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  // Never proxy, cache, or contact a third-party origin.
  if (url.origin !== self.location.origin) {
    event.respondWith(Promise.reject(new Error("Legion egress default-deny")));
    return;
  }
  if (request.method !== "GET") return;
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return (await caches.match("/offline.html")) ||
        new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
    }
  })());
});
