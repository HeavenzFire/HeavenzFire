# HeavenzFire Browser Intelligence

Single-entry browser runtime: lightweight bootstrap, same-origin SharedWorker coordinator, event-driven Service Worker cache, lazy inference client, bounded stream fan-out, and performance/readiness instrumentation.

## Local run
1. Start the local Inference Fabric with `UnifiedField/InferenceFabric/Start-HeavenzFire-InferenceFabric.ps1`.
2. From this directory run `python -m http.server 8800 --bind 127.0.0.1`.
3. Open `http://127.0.0.1:8800/` in multiple Chrome tabs.

Default endpoint: `http://127.0.0.1:11820/v1/chat/completions`; default model: `heavenzfire-unified`. The current fabric CORS allow-origin is exactly `http://127.0.0.1:8800`. Keep the fabric loopback-only.

## Runtime
- `heavenzfire-core.js` starts network registration and SharedWorker handshake in parallel.
- `inference-client.js` is dynamically imported only on the first inference request.
- SharedWorker deduplicates same request IDs only when endpoint and payload fingerprints match.
- Per-tab stream buffers are bounded (16 queued, four in flight); slow subscribers are dropped instead of growing memory without limit.
- Service Worker caches only this static app shell, never POST inference requests or responses. It uses network-first navigation with cached offline fallback.
- SharedWorker ports carry job/stream data; BroadcastChannel carries completion notifications.
- Readiness: `window.HeavenzFire.ready`, `getState()`, `hf:readiness`; stream events: `hf:inference`; cross-tab notices: `hf:cross-tab`.
- Metrics record LCP, CLS, long-task count, and worker-ready latency where supported.

## Boundaries
SharedWorker is same-origin and may be terminated; its in-memory job map is not durable. Browser unsupported states are reported rather than simulated. The inference endpoint must return real `text/event-stream`; non-streaming JSON is rejected. The local fabric continues to serialize provider calls and remains the source of inference truth. No analytics, telemetry, cookie access, or external inference provider is added.
