# Muse Sovereign Wiring — W3-12

**Status:** branch implementation candidate; local runtime and live integrations are not yet exercised by this GitHub-only build.

## Truth boundary

Proprietary Muse weights cannot be extracted or copied. This design does not attempt to do so. Muse is an external model/service reached only through a documented API or connector configured by Zach. The local control plane owns routing policy, event records, local bridge endpoints, and GitHub branch workflow. Zach supplies and controls all keys and endpoints. No credential exfiltration, hidden session reuse, or platform impersonation is implemented.

## Components

- **UnifiedField control plane:** `127.0.0.1:8765`, Python standard library, loopback-only bind, bearer auth for all operational routes, bounded JSON request bodies, no CORS.
- **Health:** unauthenticated `GET /healthz` returns process liveness only. It does not imply dependencies are healthy.
- **Status:** authenticated `GET /v1/status` probes PeerLink and Ollama and verifies the local event ledger.
- **Event anchoring:** `POST /v1/events` accepts only `heavenzfire.event.v1`; canonical JSON, SHA-256 previous-hash chain, HMAC-SHA256 record signature, fsync after append.
- **Routing:** `POST /v1/routes/plan` validates scale tiers quantum → nano → micro → cell → macro and emits an inherited-deny-by-default plan. It does not execute tools.
- **PeerLink/Ollama:** probes only explicit loopback HTTP endpoints (defaults PeerLink `127.0.0.1:18990/health`, Ollama `127.0.0.1:11434/api/tags`). No cloud fallback.
- **Sophia:** HMAC nonce handshake with protocol version; the handshake proves possession of a shared Zach-controlled secret, not identity by itself. Bind it to a separately authenticated identity/transport in deployment.
- **GitHub poller:** separate adapter uses GitHub Contents API, explicit repo and non-main branch, signed inbox envelopes, content SHA dedupe, branch-pinned outbox writes. It never writes to main/master.

## Configuration

Generate independent random secrets and store them in Zach's OS secret store. Do not commit them.

- `HF_CONTROL_TOKEN`: random bearer secret, minimum 32 characters.
- `HF_LEDGER_HMAC_KEY`: independent random key, minimum 32 bytes.
- `HF_LEDGER_PATH`: optional local ledger path (default `./state/heavenzfire-events.jsonl`).
- `HF_PEERLINK_URL`, `HF_OLLAMA_URL`: optional loopback HTTP endpoint overrides; non-loopback URLs are rejected.
- GitHub poller receives `repo`, explicit branch, token and signing key from the caller; token must be a narrowly scoped GitHub token held outside source control.

Example (PowerShell; values are placeholders—generate real random secrets locally):
```powershell
$env:HF_CONTROL_TOKEN = (python -c "import secrets; print(secrets.token_urlsafe(32))")
$env:HF_LEDGER_HMAC_KEY = (python -c "import secrets; print(secrets.token_hex(32))")
python -m sovereign_wiring.server
```

## API contract

| Method | Path | Auth | Purpose |
|---|---|---:|---|
| GET | `/healthz` | No | Process liveness only |
| GET | `/v1/status` | Bearer | Ledger verification + bridge probes |
| POST | `/v1/events` | Bearer | Append signed event |
| POST | `/v1/routes/plan` | Bearer | Validate fractal routing plan |
| POST | `/v1/sophia/handshake` | Bearer | Issue signed nonce |
| POST | `/v1/sophia/verify` | Bearer | Verify handshake proof |

Example event:
```json
{"schema":"heavenzfire.event.v1","kind":"muse.connector.requested","actor":"zach","intent":"route through configured Muse API","consequence":"external service call; provider policy applies"}
```

## GitHub inbox/outbox contract

Inbox files are JSON envelopes with a sibling `signature` field. Signature is HMAC-SHA256 over canonical JSON after removing `signature`. Poller persists acknowledged immutable Git blob SHAs in a local SQLite state file (default `./state/github-poller.sqlite3`). `poll_inbox` does not acknowledge automatically: the caller must append the corresponding event to the durable ledger first, then call `acknowledge(blob_sha)`. Until acknowledged, the item is redelivered, providing at-least-once delivery with an explicit idempotent completion key. Outbox uses GitHub Contents API and explicit `branch`; branch must not be `main` or `master`. Configure branch protection and a narrowly scoped token externally. This adapter does not merge, create PRs, or change repository protections.

## Failure and offline behavior

- Missing/short secrets: startup fails closed.
- Invalid bearer token: 401; unknown route: 404; malformed/oversized JSON: 400.
- Ledger tampering or invalid signature: startup/status fails closed; restore from a verified backup, never silently reset.
- PeerLink/Ollama unavailable: status marks that adapter unavailable; no implicit cloud fallback.
- GitHub unavailable: poller call raises; caller must retain pending work locally and retry with bounded exponential backoff + jitter. Do not mark inbox item complete until its event is durably anchored.
- Sophia secret mismatch: verification returns false.
- Offline mode: local health, routing-plan generation and ledger append remain available; GitHub polling and external Muse API calls are deferred.

## Fractal worker policy

Each scale is the same protocol participant with the same envelope and audit requirements, not an automatic grant of equal privileges. Capabilities are explicit, inherited as a maximum, and default-deny. Child workers cannot widen parent capabilities. A plan is metadata only until an independently authorized executor validates the capability grant, budget, lease, deadline, and approval state.

## Security hardening required before production

1. Run as an unprivileged OS account; protect ledger directory with restrictive ACLs and encrypted backups.
2. Keep service bound to loopback; if remote access is required, use a Zach-owned mutually authenticated tunnel/reverse proxy, not a public bind.
3. Rotate independent bearer, ledger-signing, GitHub, PeerLink, Ollama and Muse API credentials; use OS secret storage.
4. Use GitHub fine-grained token restricted to this repo and Contents read/write on the dedicated branch; branch rules should forbid main writes and require review.
5. Add durable inbox cursor/processed-SHA state, bounded retry with jitter, rate-limit handling, and transactional ledger-before-ack semantics before enabling continuous polling.
6. Use a provider-documented Muse API. Never scrape private sessions, extract weights, or reuse browser credentials.
7. Add process supervision, structured redacted logs, resource limits, backup/restore drills, dependency and SBOM scanning.

## Validation

Run from repository root:
```powershell
python -m unittest tests.test_sovereign_wiring -v
python -m compileall -q sovereign_wiring
```

GitHub-only implementation cannot run the local HTTP service, inspect local endpoint availability, validate Zach's secret-store configuration, or perform a live Muse/Sophia handshake. Those remain explicit acceptance tests for Muse verification and Zach approval.
