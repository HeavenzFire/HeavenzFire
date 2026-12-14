# Integrity Gatekeeper v1.2.0 — Console Snippet Pack

**Scope:** diagnostics for the current page origin only. No snippet installs a service worker into a third-party origin. A service worker can only be registered from a script served by the same origin (subject to secure-context and scope rules).

## Before pasting anything

- DevTools console code can access the page's privileges. Never paste code you have not read and understood (self-XSS).
- Content Security Policy may block userscripts, inline scripts, or injected code. Do not weaken CSP to make these snippets work.
- Run only in a browser profile and page you control. A userscript manager's document-start setting is separate from the console execution timing.
- Resource URLs and globals can reveal sensitive information. Redact before sharing reports.
- These snippets do not prove that a server received an event or that a request was blocked.

## A — Inspect current-origin service workers and caches

**When:** On the page whose origin you are auditing.

```js
(async () => {
  const regs = "serviceWorker" in navigator
    ? await navigator.serviceWorker.getRegistrations() : [];
  const report = {
    origin: location.origin,
    secureContext: isSecureContext,
    controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
    registrations: regs.map(r => ({
      scope: r.scope,
      active: r.active && { url: r.active.scriptURL, state: r.active.state },
      waiting: r.waiting && { url: r.waiting.scriptURL, state: r.waiting.state },
      installing: r.installing && { url: r.installing.scriptURL, state: r.installing.state }
    })),
    caches: await caches.keys(),
    timestamp: new Date().toISOString()
  };
  console.log(report);
  return report;
})();
```

**Limits:** current origin only; does not inspect other tabs, worker internals, or cache contents.

## B — Audit Gatekeeper hooks without firing telemetry

**When:** After the document-start userscript has initialized.

```js
(() => {
  const registry = window.__INTEGRITY_GATEKEEPER_DIAGNOSTICS__;
  if (!registry || typeof registry.snapshot !== "function") {
    return {
      available: false,
      reason: "Diagnostic registry not exposed by the userscript"
    };
  }
  const report = registry.snapshot();
  console.table(Object.entries(report.hooks).map(([hook, state]) => ({
    hook, ...state
  })));
  return { available: true, ...report };
})();
```

**Limits:** The registry is authoritative only for hooks registered by the actual userscript after successful installation. A missing registry means unknown, not failed. Snapshot reads function references only; it does not invoke fbq, sendBeacon, fetch, XHR, or any telemetry API.

### Userscript integration contract

Load `diagnostics.js` before installing hooks. Create one registry and register each hook only after assigning the wrapper. Example for fetch:

```js
const gatekeeperDiagnostics =
  window.__INTEGRITY_GATEKEEPER_DIAGNOSTICS__.createRegistry(window, "1.2.0");
const originalFetch = window.fetch;
function gatekeeperFetch(...args) {
  // Existing Gatekeeper policy implementation goes here.
  return originalFetch.apply(this, args);
}
window.fetch = gatekeeperFetch;
gatekeeperDiagnostics.register(
  "fetch", originalFetch, gatekeeperFetch, () => window.fetch
);
window.__INTEGRITY_GATEKEEPER__ = Object.freeze({
  version: "1.2.0",
  snapshot: () => gatekeeperDiagnostics.snapshot()
});
```

Repeat for fbq, sendBeacon, xhrOpen, and xhrSend using the exact installed wrapper and a getter that reads the current hook. Do not register a hook before its assignment succeeds. This registry reports wrapper identity; it does not validate policy behavior.

## C — Enumerate likely telemetry globals and observed resources

**When:** After page initialization.

```js
(() => {
  const pattern = /fbq|gtag|analytics|statsig|sentry|datadog|segment|amplitude|mixpanel|telemetry/i;
  const globals = Object.getOwnPropertyNames(window).filter(x => pattern.test(x));
  const resources = performance.getEntriesByType("resource").flatMap(e => {
    try {
      const u = new URL(e.name);
      return /collect|event|track|telemetry|analytics|pixel|flush|rgstr|vitals|statsig/i
        .test(u.pathname + u.hostname) ? [u.origin + u.pathname] : [];
    } catch { return []; }
  });
  return {
    origin: location.origin,
    globals,
    observedResourcePaths: [...new Set(resources)],
    timestamp: new Date().toISOString()
  };
})();
```

**Limits:** heuristic inventory of current-page globals and performance entries; no requests are made. Observed entries do not prove successful delivery. Query strings are intentionally omitted.

## D — Owned-origin unregister/cache-clear kill switch

**When:** Only on an origin you own and have explicitly added to the allowlist. The default allowlist is empty.

```js
(async () => {
  const OWNED_ORIGINS = new Set([
    // "https://your-owned-development-origin.example"
    // "http://localhost:5173"
  ]);
  const origin = location.origin;
  if (!OWNED_ORIGINS.has(origin)) throw new Error("Blocked: origin not allowlisted");
  if (prompt("Type exact origin to authorize cleanup:\\n" + origin) !== origin) {
    throw new Error("Cancelled");
  }
  const registrations = await navigator.serviceWorker.getRegistrations();
  const cachesBefore = await caches.keys();
  const workers = [];
  for (const registration of registrations) {
    workers.push({ scope: registration.scope, unregistered: await registration.unregister() });
  }
  const cacheResults = [];
  for (const name of cachesBefore) {
    cacheResults.push({ name, deleted: await caches.delete(name) });
  }
  return { origin, workers, caches: cacheResults, timestamp: new Date().toISOString() };
})();
```

**Limits:** destructive for all Cache Storage entries on that origin. Unregister does not guarantee immediate termination or release of existing controlled clients. Does not clear cookies, IndexedDB, localStorage, HTTP cache, or server data. Never run against chatgpt.com, muse.ai, or any other third-party origin.

## E — Export JSON diagnostic report

**When:** After A–C, after reviewing what will be exported.

```js
(async () => {
  const sw = "serviceWorker" in navigator
    ? await navigator.serviceWorker.getRegistrations() : [];
  const report = {
    product: "Integrity Gatekeeper",
    version: window.__INTEGRITY_GATEKEEPER__?.version ?? "unknown",
    origin: location.origin,
    timestamp: new Date().toISOString(),
    serviceWorker: {
      controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
      registrations: sw.map(r => ({
        scope: r.scope,
        active: r.active?.scriptURL ?? null,
        waiting: r.waiting?.scriptURL ?? null,
        installing: r.installing?.scriptURL ?? null
      })),
      caches: await caches.keys()
    },
    hooks: window.__INTEGRITY_GATEKEEPER_DIAGNOSTICS__?.snapshot?.() ?? null,
    telemetryGlobals: Object.getOwnPropertyNames(window)
      .filter(x => /fbq|gtag|analytics|statsig|sentry|amplitude|mixpanel/i.test(x)),
    observedResourcePaths: performance.getEntriesByType("resource").flatMap(e => {
      try { const u = new URL(e.name); return [u.origin + u.pathname]; }
      catch { return []; }
    })
  };
  const json = JSON.stringify(report, null, 2);
  const blobUrl = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = "gatekeeper-diagnostic-" + Date.now() + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  try { await navigator.clipboard.writeText(json); }
  catch (error) { console.warn("Clipboard unavailable; download attempted.", error); }
  return report;
})();
```

**Limits:** clipboard may require HTTPS and permission; download may be blocked by browser policy. Review the report before sharing.

## Acceptance boundaries

- No service-worker registration call appears in this pack.
- A–C and E are observational; D is destructive and allowlist-gated.
- CSP and same-origin policy remain in force.
- The diagnostic registry reports installation identity, not whether telemetry policy is correct.
- A browser execution is required to validate actual page integration; Node tests validate registry logic only.
