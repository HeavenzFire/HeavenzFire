# HeavenzFire Integrity Gatekeeper Service Worker

Owned-origin package only. **Never install on chatgpt.com, muse.ai, or any origin you do not own/control.** Workers require HTTPS; localhost is allowed.

## Files
- `src/sw.js`: versioned precache, bounded runtime caches, navigation network-first, static cache-first, image stale-while-revalidate, offline fallback, synthetic telemetry routes.
- `src/register-sw.js`: registration, update activation, and rollback helper.
- `public/offline.html`: precached fallback.
- `test/service-worker.test.cjs`: Node built-in unit tests.

## Install
Publish `src/sw.js` at `/sw.js`, `public/offline.html` at `/offline.html`, and serve `src/register-sw.js` from the same origin. Include the registration script in the owned application.

Worker response headers:
```http
Content-Type: application/javascript; charset=utf-8
Cache-Control: no-cache
Service-Worker-Allowed: /
```
The `Service-Worker-Allowed` header is needed only if the requested scope is broader than the script's default directory scope. Keep the worker script revalidatable.

## Behavior
- Navigation: network-first; cache only successful same-origin basic responses explicitly marked public and not private/no-store, wildcard-Vary, or Set-Cookie.
- JS/CSS/fonts: cache-first under the same response restrictions.
- Images: stale-while-revalidate with an 80-entry bound.
- Other GET and ordinary POST: pass through; no caching.
- Same-origin `/rgstr`, `/flush`, `/vitals`, `/beacon`: synthetic 204. Same-origin `/statsig`: synthetic JSON 200. No upstream request is made for matched paths.
- Cross-origin requests are not intercepted. Review route names against the owned application's actual endpoints before deployment.

## Update and rollback
An updated worker receives `HF_SKIP_WAITING` after install; activation removes obsolete package caches and calls `clients.claim()`.

Emergency rollback in the owned origin's console:
```js
await window.HFServiceWorker?.unregister();
```
This persists the disabled flag, unregisters the registration, and deletes `hf-ig-sw-*` caches. Existing controlled documents may remain controlled until navigated or closed. To re-enable, remove `hf-integrity-gatekeeper-sw-enabled` from localStorage and reload.

## Verification
Run `npm test` and `npm run check` with Node 18+. Unit tests cover route matching, same-origin isolation, cache eligibility, static asset classification, and synthetic responses. Browser integration on the actual owned origin remains a separate validation step.
