# HeavenzFire Dots Core

Dots is a local-first, owner-governed task supervisor. Its journal, owner key,
approval decisions, and lease authority remain on the workstation. It is not
a general-purpose autonomous tool executor.

## Components

- `dots-core.cjs`: append-only JSONL journal, SHA-256 hash chain, fsync,
  fail-closed replay, idempotent task creation, due-time scheduling,
  Ed25519 task approvals, signed pause/resume, expiring leases, fenced heartbeat/release, owner-approved bounded retries
  (0–5, default 2), capped backoff, and worker capability filters.
- `dots-server.cjs` / `dots.cjs`: loopback-only API, default
  `127.0.0.1:18799`, bearer authentication, bounded request bodies, and
  explicit claim/heartbeat/release/complete/fail lease routes.
- `dots-owner.cjs`: local key generation and owner-signing client. Private
  keys stay outside the repository.
- `dots-peerlink-worker.cjs`: opt-in inference adapter; disabled unless
  `HF_DOTS_PEERLINK_WORKER=true`; uses the existing PeerLink client.
- `.github/workflows/heavenzfire-dots.yml`: syntax and unit/API tests only.

## Service boundaries

- Dots control API: `127.0.0.1:18799`.
- LocalOrchestrator: `127.0.0.1:18797`.
- Existing inference gateway: `127.0.0.1:11800`.
- Existing PeerLink transport: `127.0.0.1:18990`.

Port 11800 is already the inference gateway. Dots must not bind to it.
LocalOrchestrator approval remains an independent gate; a Dots approval is not
silently converted into an Orchestrator approval.

## Run locally

Generate the owner keypair and API token on the workstation. Keep private
keys and tokens in local protected storage; never commit, upload, or paste
them into chat.

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys'
node UnifiedField/Dots/dots-owner.cjs keygen $keys
$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE = Join-Path $keys 'dots-owner-ed25519-public.pem'
$env:HF_DOTS_OWNER_PRIVATE_KEY_FILE = Join-Path $keys 'dots-owner-ed25519-private.pem'
# First enrollment (only if no token exists):
& UnifiedField/Dots/Initialize-HeavenzFire-DotsToken.ps1 -InitializeNewToken -LoadIntoCurrentSession
# For an existing session token instead, use:
# & UnifiedField/Dots/Initialize-HeavenzFire-DotsToken.ps1 -PersistExistingToken -LoadIntoCurrentSession
node UnifiedField/Dots/dots.cjs
```

For Windows persistence, the DPAPI helper stores the token under
`%LOCALAPPDATA%\\HeavenzFire\\Dots\\dots-token.dpapi` without printing it.
The system watchdog can load that token at logon when the owner public key is
also present. The PeerLink inference worker remains opt-in; it starts only when
`HF_DOTS_PEERLINK_WORKER=true` is explicitly configured and the local PeerLink
hub plus its DPAPI token are healthy.

To persist that opt-in without putting a token in an environment variable, run
`& UnifiedField/Dots/Set-HeavenzFire-DotsWorker.ps1 -Enable`. Use `-Disable` to
turn it off. The watchdog reads this per-user setting at startup; it still
requires valid Dots and PeerLink credentials and a healthy local hub.

The API is loopback-only. Do not expose port 18799 to a LAN or public network.
Run exactly one Dots process against a journal file; multi-process journal
locking is not implemented.

## Tests

```sh
node --test UnifiedField/Dots/dots-core.test.cjs UnifiedField/Dots/dots-server.test.cjs UnifiedField/Dots/dots-peerlink-worker.test.cjs
```

The focused local Dots suite passed 35/35 tests (26 core/API tests plus 9 service-arm evidence-contract tests; 0 failures, 0 cancellations, 0 skips; 1.77 seconds on the current workstation). On PR #435, the Dots test workflow `52255575472` and hardbake workflow `52255575591` each passed the same 26 + 9 test groups. CI log durations were 237.8 ms + 74.5 ms for the Dots test run and 281.4 ms + 76.7 ms for hardbake. These are test measurements, not worker-execution measurements. The currently observed listener on `127.0.0.1:18799` belongs to `heavenzfire-agent` (PID 3968), not Dots; no live Dots process or Dots task dispatch was verified. The Dots default-port collision must be resolved before claiming host deployment or live service readiness. This does not prove real PeerLink connectivity, GitHub task dispatch, or independent verification.

## Explicit limits

- Owner signatures prove possession of the configured key, not real-world
  identity.
- Hash chaining detects accidental/tampered records only when the expected
  chain head is trusted; a local attacker able to rewrite the whole journal
  can recompute it.
- Owner pause stops new leases; it does not terminate already-running work.
- Lease fencing rejects stale completion but cannot stop stale work outside
  Dots; adapters must enforce idempotency at side-effect boundaries.
- No GitHub workflow dispatch, shell execution, browser action, spending,
  outreach, publication, credential access, or destructive operation is
  enabled by this module.
- GitHub Actions workers are ephemeral CI jobs, not persistent Dots agents.
