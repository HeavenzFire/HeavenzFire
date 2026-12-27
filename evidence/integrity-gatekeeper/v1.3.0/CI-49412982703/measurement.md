# Gatekeeper v1.3.0 — measured CI evidence

## Provenance
- Repository: HeavenzFire/HeavenzFire
- Branch: feat/integrity-gatekeeper-v1.3.0
- Pull request: https://github.com/HeavenzFire/HeavenzFire/pull/373 (draft; base main)
- Tested commit: 0c6e6ef5662afe72ea3999f128f2729d28c61d76
- Workflow: Integrity Gatekeeper v1.3.0 Browser Acceptance
- Workflow run: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49412982703
- Job ID: 152093005203
- CI runner: Ubuntu 24.04
- Node: 22
- Playwright: 1.56.1
- Chromium: 141.0.7390.37
- Measured at: 2026-12-14T22:51:00.872Z
- Workflow conclusion: SUCCESS

## Measured results

| Measurement | Result |
|---|---:|
| Browser harness | **24 / 24 PASS** |
| Kill switch | **PASS** |
| Disabled enforcement fetch | HTTP 200 (native request reached Playwright route) |
| Re-enabled enforcement fetch | Synthetic HTTP 204 |
| External route hits | 1 |
| Browser console errors | 0 |
| Uncaught page errors | 0 |
| Same-origin frames observed | 1 |
| Cross-origin frame test | Not exercised (no cross-origin fixture) |
| Diagnostic lastError | null |
| Artifact upload | SUCCESS |

The Playwright runner asserted that the disabled request reached the intercepted network route and returned 200, while the re-enabled request was intercepted by Gatekeeper and returned synthetic 204. The test run therefore measured actual kill-switch behavior, not merely the API's boolean state.

The 24 browser cases exercised (items below are limited to assertions actually present in the harness):
- diagnostic registry/version and privacy-safe path recording
- Facebook pixel and Statsig telemetry URL classification
- functional configuration and ordinary application API allow behavior
- sendBeacon explicit refusal
- native same-origin fetch
- synthetic XHR status and readystatechange/load/loadend lifecycle
- descriptor hardening and deceptive-host rejection
- kill-switch enable/disable API
- same-origin iframe observation (counter monotonicity only; no cross-origin fixture)
- synthetic fetch response marker
- WebSocket/EventSource/Worker/SharedWorker blocked stubs and instanceof
- image src, CSS setProperty, preconnect href/rel in both assignment orders
- diagnostic wrapper/limitations registry

## Artifact
- Name: gatekeeper-v1.3.0-chromium-49412982703
- Artifact ID: 16819506395
- Size: 393,147 bytes
- SHA-256 digest: 8f8f00f2af8be3660dde2f6c70af3700076b57804ff07ae90dbb989eea49c389
- Retention expiry: 2027-01-13T22:51:01Z
- Contents: acceptance-results.json and acceptance-harness.png

## Failed attempts and corrections retained in the audit trail
1. Run 49412507078 failed before browser execution because Ubuntu 26.04 was unsupported by Playwright 1.56.1. Workflow runner was pinned to Ubuntu 24.04.
2. Run 49412823908 executed the browser suite successfully (24/24, kill switch PASS) but artifact upload failed because escaped GitHub expression syntax produced an invalid artifact name. Workflow expressions were corrected.
3. Run 49412982703 reran the same acceptance suite and successfully uploaded the evidence artifact. Final workflow conclusion: SUCCESS.

## Scope and limitations
This proves the page-realm implementation against the local Chromium harness under Playwright. It does not prove:
- Tampermonkey/Violentmonkey MAIN-world execution or actual document-start ordering on a user's browser.
- Full compatibility with live chatgpt.com or muse.ai application flows.
- Cross-origin iframe interception, worker-internal networking, CSS stylesheet fetch interception, or browser-native networking.
- Browser-level enforcement equivalent to extension Declarative Net Request rules or an owned-origin service worker.

Muse must still perform the independent static/security and target-browser compatibility review. Zach approval remains required before any merge to main.
