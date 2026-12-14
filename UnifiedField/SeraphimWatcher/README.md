# SERAPHIM Watcher Hierarchy

Local-first, consent-governed observation for devices, browsers, and origins the operator owns or is authorized to administer.

## Safety and scope

- Deploy the browser worker only to an origin you own/control. Registration is a deliberate site-owner action; this repository does not install on third-party sites or silently attach to arbitrary tabs.
- Consent is affirmative, exact-origin, capability-limited, and expires. Revocation disables collection immediately.
- HTTPS origins are accepted; plain HTTP is accepted only for loopback development.
- Browser observations contain origin, broad event kind, method, resource destination, and timestamp only.
- No URL paths, query strings, page text, form values, request/response bodies, headers, cookies, credentials, or IP addresses are stored.
- No outbound telemetry transport exists in the worker. No fetch, XHR, sendBeacon, WebSocket, or EventSource. IndexedDB is same-origin local storage.
- The worker does not alter requests: its fetch listener does not call respondWith.
- Registration persists, but browser service-worker execution is event-driven, not continuously resident.
- This is not an endpoint security product, packet sniffer, or guarantee of visibility into other applications.

## Hierarchy

Root -> device -> browser -> exact origin -> logical watcher shards. Thousands of watchers are data partitions scheduled through one coordinator process, not thousands of OS processes. Default 256 logical watchers/origin; hard limit 4,096 total nodes.

## Node coordinator

Run with Node.js 20+:

    node --input-type=module

Example:

    import { SeraphimWatcher, verifyLedger } from "./watcher-core.mjs";
    const consent = {
      schema: "heavenzfire.seraphim.consent.v1",
      enabled: true,
      origins: ["https://your-owned-origin.example"],
      capabilities: ["navigation", "request-metadata", "policy", "worker-health"],
      grantedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString()
    };
    const watcher = new SeraphimWatcher(consent);
    watcher.observe({ origin: "https://your-owned-origin.example", kind: "navigation", method: "GET", resourceType: "document" });
    const evidence = watcher.exportLedger();
    verifyLedger(evidence);
    watcher.revoke();

Local alert rules append chained alert entries to the same ledger: HTTP 5xx responses create high-severity upstream-server-error alerts; 401, 403, and 429 create medium-severity access-or-rate-limit alerts. Alerts remain local and contain origin/status metadata only; no notification is sent off-device. The browser worker itself does not inspect response status because it deliberately does not intercept or alter requests. The in-memory hash chain detects edits but is not a digital signature or remote attestation.

## Browser-origin worker

1. Host service-worker.js on the owned origin over HTTPS (or loopback HTTP for development).
2. Register after a deliberate user action: navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).
3. Send SERAPHIM_ENABLE from a same-origin page with confirmed: true, exactly that origin, and a finite expiresAt timestamp.
4. Send SERAPHIM_REVOKE to stop collection. Unregistering is a separate site-owner action.
5. Clear local IndexedDB through the browser's site-data controls when evidence deletion is intended.

Same-origin consent handoff:

    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({
      type: "SERAPHIM_ENABLE",
      confirmed: true,
      consent: {
        enabled: true,
        origins: [location.origin],
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
      }
    });

## Tests

    node --test watcher-core.test.mjs

Coverage: exact-origin consent, loopback restrictions, hierarchy limits, logical watcher scaling, metadata minimization, third-party rejection, revocation, expiration, hash-chain integrity, and static outbound-transport audit.

## Known limitations

- Browser service workers may be stopped by the browser between events.
- Browser IndexedDB evidence is not yet merged into the Node coordinator ledger.
- The worker sees requests initiated within its controlled scope only; it cannot see unrelated tabs, other origins, OS processes, or external network traffic.
- The Node ledger is in-memory and not durable across restarts. Production persistence needs a separately reviewed adapter.
- No alert delivery channel is enabled. Alerts should first be rendered locally; any delivery destination needs separate review and consent.
