# Integrity Gatekeeper v1.3.0 — verification pack

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/integrity-gatekeeper-v1.3.0  
**Status:** branch-only candidate; not merged, not deployed, not independently verified, not Zach-approved.

## Deliverables
- userscripts/integrity-gatekeeper/1.3.0/heavenzfire-integrity-gatekeeper.user.js
- tests/integrity-gatekeeper/1.3.0/harness.html
- docs/security/integrity-gatekeeper-v1.3.0-verification.md

## Implemented
- document-start wrappers for fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, Worker, SharedWorker, image src/srcset, source srcset, image setAttribute, CSSStyleDeclaration.setProperty/cssText, link preconnect/dns-prefetch/prefetch href and rel, and anchor ping.
- WebSocket, EventSource, Worker, and SharedWorker use Proxy construct traps to retain native new-only semantics and instanceof prototype relationships.
- @allFrames true plus matching host patterns requests independent document-start userscript execution in each eligible matching frame. This depends on userscript-manager support and MAIN-world execution; parent-frame inspection is not a substitute.
- In-memory diagnostic ring buffer capped at 500 events; diagnostics exclude query strings, fragments, request bodies, and headers.
- URL classifier with telemetry host/path rules and explicit functional-route exemptions.
- Synthetic 204 fetch and XHR outcomes; inert closed stubs for blocked WebSocket/EventSource/Worker endpoints.
- Facebook fbq no-op getter/setter lock.
- Descriptor hardening for installed hooks and an in-memory kill switch.
- Ctrl+Shift+9 toggles enforcement; API is exposed as window.__HF_IGK__.

## Hard technical limits — do not overclaim
- A service worker cannot be injected into chatgpt.com or muse.ai by a userscript. A service worker must be served from and registered by an origin controlled by its operator.
- Cross-origin iframe internals are inaccessible under the browser same-origin policy.
- Worker constructors are classified by script URL only. This implementation does not rewrite arbitrary worker source, inspect worker messages, or intercept fetch/XHR performed inside a worker. Use extension network rules for worker-originated traffic.
- @allFrames is a userscript-manager directive; frame coverage must be proven with the actual manager and browser. Frames on non-matching origins are not instrumented.
- CSS url(), browser-native networking, extension isolated worlds, requests made before hooks are installed, and page code executing earlier in the same realm are not comprehensively intercepted.
- Same-realm scripts may still replace hooks where browser descriptors or the userscript execution world permit. Descriptor hardening is not a cryptographic integrity boundary.
- Telemetry URL matching is heuristic. Validate false positives against the current application build before production use.
- Synthetic 204 responses and inert stubs can affect application behavior. Test with the kill switch and preserve an allowlist for functional endpoints.

## Usage
- Inspect: window.__HF_IGK__.diagnostics()
- Classify: window.__HF_IGK__.classify(url)
- Disable: window.__HF_IGK__.disable("reason")
- Re-enable: window.__HF_IGK__.enable()
- Toggle: Ctrl+Shift+9

The kill switch is in-memory only; a page reload returns to the configured default.

---

# Independent technical verification checklist

**Target:** HeavenzFire/HeavenzFire  
**Candidate:** feat/integrity-gatekeeper-v1.3.0  
**Verifier:** named independent technical reviewer  
**Approver:** Zach  
**Merge policy:** no merge to main without Zach's explicit approval.

## 0. Provenance
- [ ] Confirm branch name and base commit; verify main is unchanged.
- [ ] Confirm all three deliverable paths and version 1.3.0.
- [ ] Confirm userscript manager runs in the page MAIN world at document-start; record browser, manager, version, and execution mode.
- [ ] Confirm no service-worker injection or cross-origin bypass is claimed.
- [ ] Capture source SHA-256 and commit SHA.

## 1. Static review
- [ ] Review URL normalization, suffix matching, path rules, exemptions, and malformed URL behavior.
- [ ] Confirm diagnostics do not record query strings, fragments, headers, auth tokens, or bodies.
- [ ] Review each descriptor mutation for compatibility and reversibility.
- [ ] Confirm native references are captured before replacement.
- [ ] Confirm kill switch disables enforcement without reload.
- [ ] Confirm no remote code, eval, dynamic import, external dependency, telemetry, or persistent storage.

## 2. Network/API tests
- [ ] fetch: known pixel/telemetry route returns synthetic 204; normal API request reaches native fetch.
- [ ] fetch inputs: Request, URL, relative URL, malformed URL.
- [ ] XHR: blocked request emits readystatechange/load/loadend; allowed request uses native implementation.
- [ ] sendBeacon: blocked route returns false (explicit refusal); allowed route calls native implementation.
- [ ] WebSocket: telemetry route returns inert closed stub; functional socket remains native.
- [ ] EventSource: telemetry route returns inert closed stub; functional stream remains native.
- [ ] Worker and SharedWorker: telemetry-shaped script URL blocked; ordinary worker remains native; worker-internal network requests are explicitly marked out of userscript scope.
- [ ] Image src, srcset, source srcset, setAttribute(src), setAttribute(srcset), CSSStyleDeclaration.setProperty/cssText, preconnect/dns-prefetch/prefetch href/rel in both assignment orders, and anchor ping.
- [ ] fbq assignment remains no-op and is counted in diagnostics.

## 3. Realm and race tests
- [ ] Same-origin iframe present at startup, inserted later, and navigated after insertion; verify fetch/sendBeacon child hooks and record that other child APIs remain uncovered.
- [ ] Cross-origin iframe is skipped without uncaught exceptions.
- [ ] Test early inline, deferred, module, and dynamically inserted scripts.
- [ ] Test repeated iframe insertion and rapid navigation.
- [ ] Attempt to replace every wrapped descriptor; record which attempts fail or succeed; verify periodic integrity monitor reports identity changes.
- [ ] Test isolated-world userscript mode; mark unsupported unless MAIN-world interception is proven.

## 4. Compatibility / false positives
- [ ] Sign-in, session refresh, app boot, conversation load/send, streaming, uploads, and feature configuration.
- [ ] Confirm functional exemptions are not blocked.
- [ ] Compare normal operation with kill switch disabled.
- [ ] Confirm no Gatekeeper-attributable console errors or uncaught exceptions.
- [ ] Test Chromium and Firefox separately if both are in scope.

## 5. Evidence bundle naming
Store under:
evidence/integrity-gatekeeper/v1.3.0/YYYYMMDD-browser-manager/

Required evidence:
- 00-manifest.json — repo, branch, commit, source SHA-256, test date, OS/browser, manager/version, execution world.
- 01-static-review.md — reviewer, findings, descriptor matrix, residual limitations.
- 02-harness-results.json — exact harness output and pass/fail count.
- 03-network-allow-block.har — sanitized HAR; remove cookies, auth headers, bodies, and query secrets.
- 04-console-errors.txt — console output for the test window.
- 05-realm-coverage.md — top-level, same-origin, cross-origin, and worker outcomes.
- 06-compatibility-matrix.csv — feature × active/disabled × result.
- 07-screenshots/ — registry, Network evidence, harness summary.
- 08-sha256.txt — hashes for source and evidence files.
- 09-verifier-signoff.md — independent reviewer result, blockers, residual risk, timestamp.

## 6. Acceptance gates
- [ ] Main branch unchanged.
- [ ] No critical/high defects.
- [ ] No unexplained functional API blocks.
- [x] Kill switch verified in Chromium harness (disabled request reached route as HTTP 200; re-enabled request returned synthetic HTTP 204). Target-app surfaces remain pending.
- [x] Chromium acceptance harness passed 24/24 on run 49412982703; artifact uploaded. Target-app/browser-manager verification remains pending.
- [ ] Cross-origin and worker limitations documented accurately.
- [ ] Named independent technical reviewer signs exact-head verification.
- [ ] Zach explicitly approves before merge.


## 7. Branch-side hardening notes (measured source state)
- Constructor wrappers now use Proxy construct traps rather than callable wrapper functions, preserving native new-only behavior for the constructors.
- Blocked WebSocket/EventSource/Worker stubs inherit the native prototype and are covered by browser harness assertions for instanceof.
- CSS URL matcher, CSS setProperty/cssText, link resource hints, and anchor ping have best-effort page-realm hooks.
- The userscript requests independent matching-frame injection with @allFrames true; this is manager-dependent and still requires browser verification.
- A 2-second API identity monitor records replacement of the captured fetch/XHR/beacon/constructor hooks.
- These additions do not provide browser-level network blocking. Extension declarative rules or equivalent browser controls remain necessary for robust enforcement, including worker traffic, stylesheet fetches, speculative networking, and APIs not exposed to page JavaScript.


## 8. Measured CI execution — 2026-12-14

- Tested commit: 0c6e6ef5662afe72ea3999f128f2729d28c61d76
- Workflow run: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49412982703
- CI result: SUCCESS
- Runner: Ubuntu 24.04; Node 22; Playwright 1.56.1; Chromium 141.0.7390.37
- Browser harness: 24/24 PASS
- Kill switch: PASS — disabled enforcement allowed the Playwright-intercepted request (HTTP 200); re-enabled enforcement returned synthetic HTTP 204.
- Console errors: 0; uncaught page errors: 0; diagnostics lastError: null.
- Same-origin frame observations: 1. No cross-origin frame fixture was included; cross-origin behavior remains untested.
- Artifact: gatekeeper-v1.3.0-chromium-49412982703 (ID 16819506395), containing acceptance-results.json and acceptance-harness.png.
- Artifact digest: sha256:8f8f00f2af8be3660dde2f6c70af3700076b57804ff07ae90dbb989eea49c389.
- Detailed measurement record: evidence/integrity-gatekeeper/v1.3.0/CI-49412982703/measurement.md.

The CI suite injects the userscript into a local Playwright page. It does not certify userscript-manager MAIN-world execution, live chatgpt.com/muse.ai compatibility, cross-origin iframe protection, or worker-internal networking. Those remain independent verification items for a named technical reviewer.
## 9. Zero-telemetry proof gap and evidence required — 2026-12-16

### Latest harness observation

- Chromium acceptance run: `49500351379`; harness result `PASS`, 28/28 checks, Chromium 141.0.7390.37.
- Kill-switch test: native fixture response HTTP 200 while disabled; synthetic blocked response HTTP 204 while enabled.
- Harness reported `externalRouteHits: 1`, one console error (`Failed to load resource: 404`), and zero uncaught page errors. The 404 must be identified or dispositioned; the harness pass does not erase it.
- This run is a local Playwright fixture. It is not an actual Facebook/Meta, ChatGPT, Muse, browser-manager MAIN-world, or OS egress capture.

### Why zero telemetry is not yet proven

Page-realm wrappers can be bypassed by requests made before injection, extension isolated worlds, service workers, worker internals, CSS/image/speculative networking, browser-native requests, or other processes. Synthetic 204 responses in a Playwright route interception prove the test route's observed response, not that all target-app network traffic was blocked at the network boundary. A HAR from one session is also not a whole-device egress proof.

### Minimum evidence to close the gate

1. Pin exact source commit/hash, browser and OS versions, userscript manager/version, execution world, document-start timing, and enabled permissions.
2. Reproduce with a clean temporary browser profile and no signed-in personal account; test target pages only within an explicitly approved public test scope.
3. Demonstrate MAIN-world execution at document-start with the actual manager; enumerate top-level, same-origin, cross-origin, service-worker, dedicated-worker, shared-worker and extension contexts. Mark unsupported contexts as residual risk.
4. Capture sanitized HAR plus CDP Network events (requestWillBeSent, responseReceived, loadingFinished, initiator and redirect chain) for enforcement OFF and ON. Keep the original only in owner-controlled local storage; publish only a redacted derivative and manifest. Remove cookies, authorization, Set-Cookie, request/response bodies, URL query values, fragments and identifiers from any shared derivative.
5. Pair page hooks with browser-level declarative network rules for classified endpoints and test worker/service-worker/CSS/image/speculative requests. Record exact rule IDs, matches, block reasons and allowed functional endpoints.
6. Enforce default-deny egress for the tested browser process or isolated test environment; preserve firewall/DNS logs and a bounded packet capture. Verify that blocked destinations have no successful connection, not merely a synthetic page response.
7. Run a functional compatibility matrix with enforcement ON/OFF; resolve or explain the current 404 console error and the one external route hit. Independent reviewer reruns from a clean checkout.
8. State the measured scope precisely: application/browser profile/process and test interval. Do not claim whole-device zero egress unless all other processes and OS services are separately measured and controlled.

**Current disposition:** BLOCKED for zero-telemetry certification. The 28/28 fixture harness is a measured test result; it is not a zero-egress proof. No live target-site capture or whole-device packet capture was performed in this lane.
## 10. Measurement semantics and harness cleanup — 2026-12-16

- The prior `externalRouteHits: 1` was a misleading field name. In `run-playwright.mjs`, `context.route('https://www.facebook.com/tr/**', ...)` intercepts the request inside Playwright and returns a synthetic fixture response. It is a **mocked route hit**, not proof that a packet reached Facebook or left the test machine.
- The kill-switch test intentionally expects one mocked route hit while enforcement is disabled; when enforcement is enabled again, the userscript returns synthetic 204 and the route counter does not increase.
- Renamed the measurement to `mockedFacebookRouteHits` and added explicit report fields: `networkBoundary=PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY`, `zeroTelemetryProof=NOT_ESTABLISHED`.
- The local server now returns 204 for the intentional `/__gatekeeper_privacy_test` probe rather than logging a spurious 404. This does not alter the page-hook privacy test; it removes an unrelated fixture error.
- This narrows interpretation of the existing 28/28 fixture result. The result is functional acceptance of the test harness only. No browser-level firewall rule, NetLog, packet capture, real Facebook request, or whole-device egress test has been run.

**Certification remains BLOCKED.** Do not label this build zero-telemetry or zero-egress.
### Revised fixture rerun — exact measurement

- Workflow run: [49908902221](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49908902221), exact PR head `a642541f667473fdb4c08900b4b4f855afa664e7`.
- Harness: **28/28**; kill-switch: passed (disabled request received the Playwright fixture's synthetic 200; re-enabled request received userscript synthetic 204).
- `mockedFacebookRouteHits=1`; `networkBoundary=PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY`; `zeroTelemetryProof=NOT_ESTABLISHED`.
- `consoleErrors=[]`; `pageErrors=[]`. The intentional privacy-probe fixture now returns 204, removing the previous fixture 404.
- This remains a fully synthetic local Playwright acceptance run. The single mocked route hit is expected for the kill-switch-disabled test and did not establish a successful external connection.