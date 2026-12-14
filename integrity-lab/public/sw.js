const CACHE_VERSION = "integrity-lab-v1";
const TELEMETRY_PATHS = new Set([
  "/telemetry/rgstr",
  "/telemetry/flush",
  "/telemetry/vitals",
  "/telemetry/pixel",
  "/telemetry/frame"
]);

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!TELEMETRY_PATHS.has(url.pathname)) return;

  event.respondWith(new Response(null, {
    status: 204,
    headers: {
      "X-Integrity-Lab": CACHE_VERSION,
      "Cache-Control": "no-store"
    }
  }));
});
