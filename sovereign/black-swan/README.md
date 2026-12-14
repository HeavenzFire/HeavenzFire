# BLACK SWAN — Sovereign Instance v0.1

A branch-scoped, offline-first control plane for a user-owned HeavenzFire node. It is a lawful replacement for subscription-bound inference dependencies: it uses locally installed open-weight models and never attempts to bypass another provider's quota, authentication, account, or server controls.

## Current implementation

- Loopback-only HTTP control plane (default \`127.0.0.1:8765\`).
- Ollama local model inventory and bounded local chat; model must exist in live \`/api/tags\`.
- Read-only health polling for local Ollama (\`11434\`) and HeavenzFire orchestrator (\`18797\`).
- Explicit Sophia extension handshake contract with read-only capability list.
- Default-deny egress: HTTP loopback only; non-loopback requires HTTPS and exact origin in \`HF_SWAN_EGRESS_ALLOWLIST\`.
- Optional PeerLink health probe; disabled unless \`HF_SWAN_PEERLINK_URL\` is configured. A remote PeerLink origin must be allowlisted.
- Local Ed25519 identity keypair and signed portable-memory export/import.
- Append-only SHA-256 hash-chain event ledger. Event details are digested; prompts and model output are not stored.
- No analytics, telemetry, advertisements, cloud inference fallback, or third-party runtime dependencies.

## Run

Node.js 20+:

    cd sovereign/black-swan
    npm test
    npm start

PowerShell:

    $env:HF_SWAN_HOST = '127.0.0.1'
    $env:HF_SWAN_PORT = '8765'
    $env:HF_SWAN_OLLAMA_URL = 'http://127.0.0.1:11434'
    $env:HF_SWAN_ORCHESTRATOR_URL = 'http://127.0.0.1:18797'
    node .\server.cjs

The control plane refuses non-loopback binds. If port 8765 is already owned by another Windows service, do not terminate or hijack that listener. Set \`HF_SWAN_PORT\` to a free loopback port until the existing owner is identified and an authorized integration is agreed.

## API

- \`GET /health\`
- \`GET /api/v1/extension/handshake\`
- \`GET /api/v1/identity\`
- \`GET /api/v1/runtime\`
- \`POST /api/v1/chat\` — \`{ "model": "installed-model-name", "prompt": "..." }\`
- \`POST /api/v1/poll/run\`
- \`GET /api/v1/ledger/verify\`
- \`GET /api/v1/memory/export\`
- \`POST /api/v1/memory/import\` — \`{ "envelope": <signed export> }\`
- \`GET /api/v1/peerlink/health\` — optional and disabled by default

## Egress policy

Default: deny. Local HTTP is allowed only to loopback hosts. Remote connections are allowed only when all of these are true:
1. The destination uses HTTPS.
2. Its exact origin appears in \`HF_SWAN_EGRESS_ALLOWLIST\` (comma-separated origins).
3. The specific adapter explicitly requests it.

Redirects are rejected. Credentials embedded in URLs are rejected. The current release does not create arbitrary browser fetch, proxy, tunnel, or remote shell capabilities. The host firewall remains the enforcement boundary; application policy alone is not a system-wide firewall.

## Identity and memory portability

Identity is a local Ed25519 keypair under \`data/identity\`. Back up the private key securely before migrating; losing it means losing continuity of that cryptographic identity. Memory exports are JSON-compatible, schema-versioned, digest-checked, and signed. Import verifies the included public-key signature and content digest. This is self-contained integrity, not a global identity trust system: establish the source fingerprint through a trusted out-of-band channel before accepting a new identity.

## Sophia / PeerLink integration boundary

The handshake endpoint is an adapter contract, not proof that the installed Sophia extension is connected. The BrowserBridge Manifest V3 extension now has a pinned loopback host permission and a handshake health probe; reload/install in Chrome and a real browser-origin handshake remain unverified. PeerLink health defaults to the local loopback hub at 127.0.0.1:18990. Remote PeerLink health requires an explicit HTTPS URL and exact-origin allowlisting. PeerLink task dispatch and remote inference round-trip remain unverified.

## Honest status

- Implemented in this branch: service, local Ollama adapter, local poller, loopback and origin checks, signed memory export/import, hash-chain ledger, unit/integration tests.
- Measured on ZDH (2026-12-14): control plane started on 127.0.0.1:8765; Ollama model inventory, Orchestrator, and PeerLink health all returned HTTP 200; a live qwen2.5:3b inference request returned BLACK_SWAN_LOCAL_INFERENCE_OK.
- Test evidence: 14/14 BLACK SWAN tests and 13/13 BrowserBridge extension/snapshot tests passed; git diff --check passed. A live Chrome-extension-origin handshake simulation returned HTTP 200 with the exact pinned CORS origin; actual extension reload/install remains unverified.
- Not yet verified: extension reload/install in the active Chrome profile, browser-origin handshake from the installed extension, PeerLink remote-worker inference round-trip, system-wide egress firewall enforcement, and restore onto a second machine.
- Not claimed: zero network packets at the OS level, hardware-rooted key protection, production high availability, or cryptographic identity federation.

## Safety and operational notes

- Do not expose the control plane to LAN/WAN.
- Keep \`data/identity/identity-private.pem\` private; never commit \`data/\`.
- Do not put API keys, bearer tokens, personal prompts, or raw memory in the ledger.
- Use local model licenses that permit the intended deployment.
- A local model removes per-request hosted inference quotas, not compute, storage, electricity, bandwidth, or model-license obligations.