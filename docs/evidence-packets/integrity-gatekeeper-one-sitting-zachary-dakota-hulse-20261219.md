# Integrity Gatekeeper v1.3.0 — one-sitting evidence packet

**Owner:** Zachary Dakota Hulse  
**Packet date:** 2026-12-19  
**Repository:** [HeavenzFire/HeavenzFire](https://github.com/HeavenzFire/HeavenzFire)  
**Candidate branch:** `feat/integrity-gatekeeper-v1.3.0`  
**Candidate evidence-record commit:** `4a0bd06a96c4a63db7feab82f28dda83c2518884`  
**Pull request:** [#373](https://github.com/HeavenzFire/HeavenzFire/pull/373) — open, branch-only candidate; not merged or deployed.

## 1. Numbers first

| Measure | Result | What it actually means |
|---|---:|---|
| Expanded browser fixture harness | **28/28 PASS** | Synthetic local Playwright Chromium acceptance assertions |
| Kill-switch test | **PASS** | Disabled: mocked route returned 200; re-enabled: Gatekeeper returned synthetic 204 |
| Mocked Facebook route hits | **1** | Expected route interception in the kill-switch test; not a successful external connection |
| Console errors / page errors | **0 / 0** | Counts from the recorded run |
| Network boundary | `PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY` | Browser automation route interception only |
| Zero-telemetry proof | **NOT ESTABLISHED** | Explicit machine-readable result |
| OS/browser-level egress denial | **NOT MEASURED** | No firewall, packet capture, NetLog, or whole-device test in this evidence |
| Live ChatGPT/Muse compatibility | **NOT MEASURED** | Target application and userscript-manager compatibility remain pending |
| Test executions in this documentation task | **0** | No Gatekeeper workflow was rerun |

**Latest recorded 28-case run:** [GitHub Actions run 49908902221](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49908902221), workflow conclusion SUCCESS, run 30, exact tested head `a642541f667473fdb4c08900b4b4f855afa664e7`. The subsequent evidence-record commit `4a0bd06a96c4a63db7feab82f28dda83c2518884` records the exact interpretation and explicitly retains the zero-egress gap. Do not conflate the evidence-record commit with the exact commit tested by the run.

## 2. Scope and assumptions

The v1.3.0 userscript installs page-realm hooks for fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, Worker/SharedWorker constructors, image/source resource attributes, CSS style setters, resource-hint links, and anchor ping. It classifies selected telemetry-shaped URLs, applies synthetic responses or inert stubs, records a bounded in-memory diagnostic ring, and provides a reversible in-memory kill switch.

Assumptions/dependencies:
- Actual interception depends on userscript-manager support for MAIN-world execution, document-start timing, `@allFrames`, matching host permissions, and browser behavior. These have not been independently validated on a user's installed manager.
- URL matching is heuristic and requires false-positive review against the current application build.
- The Playwright harness injects the script into a controlled local Chromium page; it does not reproduce every browser extension/userscript execution context.
- The one mocked Facebook route hit is part of the local kill-switch fixture. The fixture route returns its own synthetic 200 response.
- The recorded 28/28 count is fixture acceptance, not coverage of every browser API, origin, process, or network path.

## 3. Honest negatives and security boundary

**Zero-egress and zero-telemetry are unproven. Do not label this candidate zero-telemetry, zero-egress, or certified.**

The page-realm userscript cannot comprehensively control:
- Requests made before hooks install, from extension isolated worlds, or from other processes.
- Service-worker traffic, worker-internal fetch/XHR, browser-native networking, CSS URL fetches, speculative networking, or APIs not exposed to the page realm.
- Cross-origin iframe internals under the same-origin policy; frames on non-matching origins are not instrumented.
- Requests that bypass or replace page-realm hooks.
- All requests made by the target applications or other browser tabs.

The source documentation expressly states that service workers must be served and registered by an origin controlled by its operator; a userscript cannot inject a service worker into chatgpt.com or muse.ai. Descriptor hardening is not a cryptographic integrity boundary. Synthetic 204 responses and inert stubs can affect application behavior and can create false positives.

The minimum zero-egress evidence still required is independent host/OS boundary validation: clean temporary profile, exact browser/OS/userscript-manager versions, document-start MAIN-world proof, explicit origin/frame/worker coverage, sanitized network capture, firewall or equivalent network-boundary evidence, and independent review. A single HAR or Playwright route fixture is insufficient for whole-device proof.

## 4. Reproduce in one sitting

Environment recorded by the v1.3.0 workflow:
- Ubuntu 24.04
- Node 22
- Playwright 1.56.1
- Chromium 141.0.7390.37

From a clean checkout of the exact candidate head (or the exact run head when reproducing run 49908902221):

```bash
git checkout a642541f667473fdb4c08900b4b4f855afa664e7
node --version
npm install --no-save --no-package-lock playwright@1.56.1
npx playwright install --with-deps chromium
node tests/integrity-gatekeeper/1.3.0/run-playwright.mjs
```

Expected recorded headline: harness 28/28; kill switch PASS; disabled fetch 200; re-enabled fetch 204; `mockedFacebookRouteHits=1`; `networkBoundary=PLAYWRIGHT_ROUTE_INTERCEPTION_ONLY`; `zeroTelemetryProof=NOT_ESTABLISHED`; consoleErrors=[]; pageErrors=[].

The workflow file pins the runner to Ubuntu 24.04 and Node 22, installs Playwright 1.56.1, installs Chromium, runs the command above, and uploads the test-results directory. For the current PR candidate, inspect the workflow and rerun on its current head before relying on the historical result.

## 5. Provenance

| Artifact | Path / identity |
|---|---|
| Userscript | `userscripts/integrity-gatekeeper/1.3.0/heavenzfire-integrity-gatekeeper.user.js`, blob `397cd52832c9d8b7d5259cb5a8c4025902203107` |
| Harness | `tests/integrity-gatekeeper/1.3.0/harness.html`, blob `125670278b22fbeeaaf84b703ab86a82ac398014` |
| Playwright runner | `tests/integrity-gatekeeper/1.3.0/run-playwright.mjs`, blob `e4f77e5ae68ed4252c10bc21a244b1bc53c474e9` |
| Workflow | `.github/workflows/integrity-gatekeeper-v130.yml`, blob `5b8cf8071a0ed34f814d2756d899a175628ee2ba` |
| Verification pack | `docs/security/integrity-gatekeeper-v1.3.0-verification.md`, blob `0a6f1fa32e42fc35a40e228d191c42a947309e59` |
| Evidence update commit | `4a0bd06a96c4a63db7feab82f28dda83c2518884` |
| Tested run/head | [Run 49908902221](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49908902221) / `a642541f667473fdb4c08900b4b4f855afa664e7` |
| Pull request | [#373](https://github.com/HeavenzFire/HeavenzFire/pull/373), open branch-only candidate |

Earlier baseline run 49412982703 recorded 24/24, not 28/28, and uploaded artifact `gatekeeper-v1.3.0-chromium-49412982703` (ID 16819506395; SHA-256 `8f8f00f2af8be3660dde2f6c70af3700076b57804ff07ae90dbb989eea49c389`). It is a separate earlier baseline and must not be substituted for the expanded 28-case run.

## 6. What this packet does NOT claim

No zero-egress guarantee, zero-telemetry certification, browser firewall equivalence, live-site compatibility, complete iframe/worker coverage, legal compliance, certification, or proof of safety is claimed. This is a page-realm interception prototype with a passing synthetic browser fixture and material unverified network boundaries. The PR remains open and the candidate is not merged or deployed.
