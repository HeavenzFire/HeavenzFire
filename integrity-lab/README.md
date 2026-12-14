# HeavenzFire Integrity Lab — Instance 4

Branch-only verification harness for Integrity Gatekeeper. This fixture tests browser behavior on an origin controlled by the operator. It does **not** install a service worker into chatgpt.com or muse.ai and does not claim that the existing userscript blocks every transport.

## Requirements

- Node.js 20+
- Chromium-based browser for service-worker checks
- Integrity Gatekeeper userscript installed separately only when testing its actual behavior

## Run

```sh
cd integrity-lab
npm test
npm start
```

Open http://127.0.0.1:8787, wait for the service worker to become ready, then select **Run browser checks**.

## What is measured

- Node tests exercise real HTTP requests against the local fixture, including a positive telemetry-collector control and legitimate API controls.
- Browser checks verify service-worker synthetic response marker headers for same-origin fetch requests and a dedicated worker.
- The collector endpoint records arrivals in memory; `/__test/arrivals` returns those records.
- Resource Timing entries are supplementary diagnostics, not proof of absence.
- The service worker intentionally intercepts only listed same-origin telemetry paths.

## Transport coverage and limits

| Transport | Automated coverage | Limitation |
|---|---|---|
| fetch | Browser + Node | SW marker and collector arrival |
| XHR | Not yet automated | Add XHR browser fixture and assert marker |
| sendBeacon | Not yet automated | Requires userscript refusal assertion and collector check |
| WebSocket | Not yet automated | Needs a WS server fixture and connection instrumentation |
| EventSource | Node SSE endpoint only | Browser blocking not asserted |
| image pixel | Not yet automated | Add image fixture and collector check |
| Worker | Browser same-origin worker | Tests SW-controlled worker fetch |
| iframe | Not yet automated | Add frame fixture and navigation assertions |

**Do not report full transport PASS until every row has an executable assertion and independent collector evidence.**

## Third-party application regression

Chat login, authenticated session behavior, and chat streaming must be tested manually against the real application with the userscript enabled. Do not use the local fixture's unauthenticated endpoints as substitutes. Record browser version, userscript version, exact steps, and screenshots/exported Network evidence.

## Honest verdict rules

- PASS: assertion executed and observed evidence meets its expected result.
- FAIL: a required assertion fails or prohibited traffic reaches the controlled collector.
- INCONCLUSIVE: not executed, unsupported, or evidence cannot distinguish blocked from transmitted.
