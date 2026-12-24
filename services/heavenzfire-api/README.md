# HeavenzFire API

The API is a single authenticated server-side interface for configured provider adapters, the bounded agent swarm, and Unified Field clients. It defaults to loopback and does not expose provider credentials to clients.

## Routes

- `GET /health` — service status; in tailnet-only mode, remote health requests also require a valid bearer token.
- `GET /v1/models` — authenticated model listing.
- `POST /v1/chat/completions` and `/v1/generate` — authenticated provider calls.
- `POST /v1/swarm/run` — bounded specialist fan-out over configured providers.
- `POST /v1/mesh/run` — current mainline mesh integration.

All protected routes require `Authorization: Bearer <configured HF_API_KEYS entry>`. Provider credentials remain in the server process environment or an OS-protected secret store; they are never accepted from browser or worker payloads.

## Default local operation

The default bind is `127.0.0.1:18796`. Leave it there for same-device use. Do not set `HF_ALLOW_REMOTE_BIND=true` on an internet-facing host.

## Optional exact-peer Tailscale IPv4 mode

`HF_TAILNET_ONLY=true` enables a narrow direct tailnet listener for a device that cannot run Tailscale Serve. In this mode, the server binds internally to `0.0.0.0` but rejects each non-loopback request unless its source IPv4 address is both in `100.64.0.0/10` and an exact member of `HF_TAILNET_ALLOWED_CLIENTS`. Non-loopback requests, including `/health`, also require a bearer token. Every configured `HF_API_KEYS` entry must be at least 32 characters. The mode does not use the broad `HF_ALLOW_REMOTE_BIND` switch.

Configuration names are `HF_API_KEYS`, `HF_TAILNET_ONLY`, `HF_TAILNET_ALLOWED_CLIENTS`, `PORT`, and `HF_HOST`. Keep all actual key values in the operator's protected environment; never store them in repository files, task JSON, logs, browser code, or chat. Do not use public port forwarding or Funnel for this listener.

Before relying on tailnet mode, verify the source address actually observed by the server in a controlled two-device test. A software unit test with an injected address resolver is not evidence of live network reachability or device identity.

## Runtime and validation

Requires Node.js 18+ and no third-party runtime dependency. `npm test` runs local contract tests with mocked provider calls; it does not call paid providers or prove external provider availability. The swarm is bounded multi-call orchestration, not separate model instances, independent verification, or automatic code modification.

Keep rate limits, quotas, provider credentials, and network ACLs operator-controlled. No deployment or public exposure is implied by enabling this optional transport.
