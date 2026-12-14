/* Minimal same-origin offline shell worker. No third-party requests or telemetry. */
const CACHE = "heavenzfire-shell-v1";
const SHELL = ["/"];
self.addEventListener("install", event => {
  event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(SHELL);await self.skipWaiting();})());
});
self.addEventListener("activate", event => {
  event.waitUntil((async()=>{for(const key of await caches.keys())if(key!==CACHE)await caches.delete(key);await self.clients.claim();})());
});
self.addEventListener("fetch", event => {
  const request=event.request, url=new URL(request.url);
  if(request.method!=="GET" || url.origin!==self.location.origin) return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try { const response=await fetch(request); if(response.ok && response.type==="basic") await cache.put(request,response.clone()); return response; }
    catch { return (await cache.match(request)) || (await cache.match("/")) || Response.error(); }
  })());
});
self.addEventListener("sync", event => {
  if(event.tag!=="heavenzfire-outbox") return;
  // The application owns the durable outbox and explicit allowlisted transport.
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(clients=>clients.forEach(c=>c.postMessage({type:"heavenzfire.sync-needed",schema:"heavenzfire.event.v1"}))));
});
