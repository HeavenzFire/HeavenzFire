# W4 application egress routing inventory — 2026-12-14

## Verified boundary

`UnifiedField/EgressGateway/egress-gateway.cjs` is a request adapter with HTTPS-only destination validation, host allowlisting, DNS validation/pinning, redirect reauthorization, restrictive request-header handling and privacy-minimized audit events. It is not a transparent network proxy and does not intercept arbitrary Node, browser, native or OS traffic. It currently rejects request bodies and methods outside its narrow read-only contract; it is not suitable for inference POST requests.

## Strict local-only application gate

Set `HF_EGRESS_STRICT_LOCAL_ONLY=true` to fail closed on known application egress routes:
- W4 adapter denies remote requests.
- PeerLink client and agent reject non-loopback hub URLs.
- PeerLink hub refuses non-loopback bind addresses.
- Local orchestrator rejects the external `heavenzfire-api` provider.
- Local Ollama/llama.cpp and Digital Brain services remain loopback endpoints.

This is application-level enforcement for the audited paths, not a system-wide firewall. It does not prove that unrelated processes, plugins or newly added code cannot open sockets directly.

## Application routing inventory

| Component | Observed outbound/network path | Classification | W4 mediated? |
|---|---|---|---|
| PeerLink client | Uses injected `fetchImpl` to submit/poll a configured PeerLink hub; non-loopback hub URLs require HTTPS and redirects are rejected | Control-plane request; bearer-authenticated; can be remote | No |
| PeerLink agent | Uses configured local inference endpoint | Loopback inference | No remote route intended |
| Local orchestrator | Calls local Gateway API at `127.0.0.1:18796`; provider gateway may make upstream calls | Local gateway hop; upstream implementation not proven here | Unknown / not proven |
| Digital Brain | Calls local inference endpoint `127.0.0.1:11800` and local vision endpoint `127.0.0.1:11802` | Loopback model services | No remote route intended |
| Digital Brain → Avatar Body | Proxies allowlisted API paths to loopback Avatar Body | Local-only service hop | No remote route intended |
| Digital Brain → Voice | Proxies allowlisted API paths to loopback voice service `127.0.0.1:8793` | Local-only service hop | No remote route intended |
| Whisper.cpp / Piper | Launches local binaries with constrained child-process environment | Local subprocess | No remote route intended |
| Avatar Body | Binds loopback; simulates movement only | Local-only service | No remote route intended |

## Required work before claiming full coverage

1. Add an authenticated loopback forwarder with explicit per-application identity and host/path allowlists.
2. Support bounded POST/JSON only where explicitly required; never write request bodies, prompt text, authorization headers or response payloads to audit logs.
3. Preserve HTTPS certificate validation, DNS pinning, redirect reauthorization, strict timeouts, cancellation and bounded response sizes.
4. Route PeerLink remote control-plane requests through the forwarder, or explicitly disallow remote hubs in strict local-only mode.
5. Inspect the local Gateway API's upstream provider implementation and prove whether it uses W4; otherwise classify it as an unmediated external egress path and block it in strict mode.
6. Add integration tests with a controlled local upstream proving allowed requests, denied hosts, DNS rebinding, redirects, POST body bounds, header stripping, cancellation and absence of body/secret logging.
7. Add OS firewall policy as a separate defense-in-depth control; the request adapter alone cannot prevent another application from opening sockets directly.

## Current security posture

- W4 must not be described as zero-egress or application-wide. Strict mode blocks known remote routes but is not an OS firewall.
- The current local voice, Digital Brain inference/vision and Avatar Body paths are configured as loopback/local process routes.
- Strict local-only mode also denies the audited external Bing search, Gemini provider, public URL monitoring, remote Termux backends, remote PeerLink hubs and remote OpenAI-compatible/Ollama provider endpoints.
- PeerLink remote hub traffic is HTTPS-constrained but bypasses W4.
- The local orchestrator's gateway upstream is not verified from the code inspected in this work and remains an explicit unresolved egress path.
- A source-level egress coverage test checks the audited guard call sites, but this is not a live network denial test. No live packet capture, firewall audit, DNS pinning test across every application, or external network denial test has been performed on ZDH.

**Activation requirement:** strict local-only mode is currently opt-in, not the default. Unless every relevant process is launched with `HF_EGRESS_STRICT_LOCAL_ONLY=true`, its external-provider paths remain available according to their individual configuration. A production deployment that promises zero external egress must set and verify this flag for every process/service; this repository change alone does not enforce that deployment setting.

**Out-of-scope egress boundary:** this source audit does not prove that every static HTML/CSS asset, browser extension, service-worker-forwarded fetch, third-party library, plugin, or unrelated operating-system process is offline. A separate resource-origin inventory and live packet-capture/firewall test on ZDH are still required before claiming zero network egress.

## Second-pass outbound-call-site coverage

A repository code search for `fetch(`, `https.request`, `http.request`, `WebSocket` and `axios` identified the following additional call sites. The guards below are application-level controls and only activate when `HF_EGRESS_STRICT_LOCAL_ONLY=true`.

| Component | Remote-capable path | Strict-mode behavior |
|---|---|---|
| `services/heavenzfire-api/server.cjs` | Gemini API; OpenAI-compatible provider; local Ollama option | Gemini denied; configured OpenAI-compatible and Ollama endpoints must be loopback |
| `UnifiedField/BrowserBridge/bridge-server.cjs` | Bing RSS web research; configurable inference endpoint | Bing research denied; inference endpoint must be loopback |
| `services/reliability-monitor/monitor.cjs` | User-configured public HTTPS probes | Public monitoring denied |
| `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs` | Configurable Ollama/OpenAI-compatible endpoints | Both configured endpoints must be loopback |
| `UnifiedField/InferenceFabric/heavenzfire-ai-gateway.cjs` | Configurable Ollama/OpenAI-compatible endpoints | Both configured endpoints must be loopback |
| `UnifiedField/InferenceFabric/heavenzfire-inference-fabric.cjs` | Ollama and llama.cpp model endpoints | Both configured endpoints must be loopback |
| `UnifiedField/TermuxAgent/fabric.cjs` | Local HTTP and allowlisted remote HTTPS backends | Remote HTTPS allowlist disabled; loopback only |
| `UnifiedField/AgentHive/cloud-hive-runner.cjs` | Configurable PeerLink hub | Shared PeerLink client URL validator enforces loopback |
| `UnifiedField/LocalOrchestrator/cloud-runner.cjs` | PeerLink runtime | Shared PeerLink client validator enforces loopback |
| `UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs` | Model endpoint | Always restricted to loopback |
| `UnifiedField/QuantumLab/heavenzfire-mesh-bridge.cjs` | Local runtime endpoint | Fixed loopback endpoint |
| Digital Brain / Avatar Body servers | Local browser-to-service APIs | Reject non-loopback Host and unapproved Origin; Avatar Body CORS allowlist includes local UI ports 8797, 8799 and 8800 |

A source-level regression test checks these call-site guards: `tests/strict-local-egress-coverage.test.cjs`. Runtime regressions also exist for the W4 adapter, PeerLink, orchestrator, reliability monitor, Avatar Body Host/CORS protection and Digital Brain Host/Origin protection. These tests are configured in the PR workflows but remain unverified until GitHub Actions completes them.

**Activation requirement:** strict local-only mode is currently opt-in, not the default. Unless every relevant process is launched with `HF_EGRESS_STRICT_LOCAL_ONLY=true`, its external-provider paths remain available according to their individual configuration. A production deployment that promises zero external egress must set and verify this flag for every process/service; this repository change alone does not enforce that deployment setting.

**Out-of-scope egress boundary:** this source audit does not prove that every static HTML/CSS asset, browser extension, service-worker-forwarded fetch, third-party library, plugin, or unrelated operating-system process is offline. A separate resource-origin inventory and live packet-capture/firewall test on ZDH are still required before claiming zero network egress.
