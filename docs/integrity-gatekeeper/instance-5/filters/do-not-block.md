# Protected dependency policy — documentation, not wildcard exception rules.

Never add broad blocking for these categories:
- chatgpt.com and muse.ai first-party application origins
- observed first-party login, OAuth callback, session refresh, and CAPTCHA flows
- observed first-party conversation/generation APIs
- SSE/fetch streaming and WebSocket upgrade endpoints
- file upload/download and media endpoints
- first-party bootstrap/configuration/static asset dependencies

Statsig: block only observed /v1/rgstr registration requests; preserve initialize/config/feature-gate requests unless independently proven optional.
Sentry: ingestion may support diagnostics; block only if acceptable to lose.
Never use $important on these filters. Never globally block fetch, XHR, websocket, eventsource, connect-src, or application origins.

## Login/streaming risk flags
- HIGH: broad hostname blocks, broad origin blocks, generic /flush or /vitals matches, global fetch/XHR/WebSocket blocks.
- MEDIUM: Statsig registration, Sentry ingestion, Hotjar/Clarity paths.
- LOW: confirmed dedicated pixel/session-recording/event-ingestion paths.

These labels are engineering risk estimates, not live-browser measurements.
