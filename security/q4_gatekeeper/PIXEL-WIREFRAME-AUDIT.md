# Q4 Pixel / Wireframe / Beacon Audit

## Scope and authorization
- [ ] Record the exact Zach-owned device locally; do not commit serials, account IDs, IPs, cookies, or secrets.
- [ ] Record each explicitly authorized origin (scheme + host + port).
- [ ] Confirm ownership/authorization for every origin before scanning or testing.
- [ ] Do not test third-party origins, bypass access controls, or evade quotas/paywalls.
- [ ] Keep audit traffic minimal and use staging where available.

## Pixel and beacon inventory

| Field | Required evidence |
|---|---|
| Page/route | Exact first-party URL or route identifier |
| Element | Script, iframe, image, fetch/XHR, websocket, beacon, service worker |
| Destination | Exact origin and request path; redact query values |
| Initiator | HTML element, script URL, source location, or service worker |
| Purpose | Necessary functional purpose, or unknown |
| Data | Payload field names only; never retain personal values |
| Consent | Whether user consent is required and how it is enforced |
| Decision | Allow, block, or manual review with reason |
| Evidence | Timestamp, sanitized HAR/request log, and screenshot reference |

Inspect for:
- Invisible 1x1 images, CSS background requests, tracking query parameters.
- navigator.sendBeacon, fetch/XHR collection endpoints, WebSockets and EventSource.
- Third-party scripts, tag managers, analytics SDKs, session replay and heatmaps.
- Iframes, embedded media, fonts, maps, chat widgets and remote error reporting.
- Service-worker registration, cache writes, background sync and periodic sync.
- Inline scripts and dynamically inserted script/iframe/image elements.
- CSP violations, redirects, DNS prefetch, preconnect and speculative requests.

## Wireframe review
- [ ] Every remote dependency is visible in the wireframe dependency inventory.
- [ ] No hidden consent dark patterns, preselected optional consent, or deceptive controls.
- [ ] Consent choices are equally accessible and reversible.
- [ ] Essential and optional functions are separated.
- [ ] No pixel, analytics, advertising, session replay, or telemetry element is omitted.
- [ ] Error, loading, empty, and redirect states are included.
- [ ] Keyboard, screen-reader, focus, and reduced-motion behavior are documented.
- [ ] Data-flow annotations identify collection, storage, recipients, and retention.

## Acceptance criteria
1. First-party requests work.
2. Every non-first-party origin is denied unless explicitly approved.
3. Known tracking hosts and collection-style paths are denied, even if accidentally allowlisted.
4. Unknown destinations fail closed.
5. No unapproved outbound request is observed in a real browser/network capture.
6. Browser, service-worker, DNS, proxy, CDN, server, and hosting egress are assessed separately.
7. Evidence is sanitized and retained locally under the owner's policy.

## Limits
The Python gatekeeper is a deterministic policy evaluator, not a browser extension,
firewall, DNS filter, CSP deployment, or device agent. Passing unit tests do not
prove zero outbound traffic. Device enforcement requires an authorized local
integration and measured runtime network capture. Server-side enforcement requires
separate review of application, reverse proxy, CDN, hosting, DNS, and dependencies.
