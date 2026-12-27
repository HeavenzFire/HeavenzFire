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
$env:HF_DOTS_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
node UnifiedField/Dots/dots.cjs
```

The API is loopback-only. Do not expose port 18799 to a LAN or public network.
Run exactly one Dots process against a journal file; multi-process journal
locking is not implemented.

## Tests

```sh
node --test UnifiedField/Dots/dots-core.test.cjs UnifiedField/Dots/dots-server.test.cjs UnifiedField/Dots/dots-peerlink-worker.test.cjs
```

The focused workflow checks syntax and unit/API behavior, including lease
heartbeat, cooperative release, bounded retries, and Dots service-arm
provenance validation. The six-arm GitHub run at branch commit `b233b714fb9d81ae922d0645fb776e2e05429553` recorded 4 PASS and 2 ABSTAIN, 0 FAIL, 173/173 tests passing, a verified evidence ledger, and no missing arm artifacts. The two ABSTAIN arms remain explicit; a green workflow does not convert them into PASS. This does not
prove host deployment, real PeerLink connectivity, GitHub task dispatch, or
independent verification.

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

## GitHub dispatch and reconnect evidence

`github-evidence-adapter.cjs` provides a bounded, injected GitHub Actions workflow-dispatch contract and a separate evidence reconciler. It is **disabled by default** and performs no network access unless an owner explicitly enables it with an injected credential provider and transport. The workflow ID must be allowlisted, the ref is fixed to `hardbake/local-orchestrator-dots`, and the envelope binds task UUID, canonical Dots task digest, full source commit, capabilities, expiry, and idempotency key.

The append/fsync SHA-256 dispatch ledger reserves an idempotency key before transport. A lost response is recorded as `unknown` and is never automatically retried, avoiding duplicate workflow dispatch. Credentials are passed only to the injected transport and are not stored in the ledger or payload.

Evidence reconciliation requires an injected trusted GitHub API verifier; caller-supplied run fields alone are not trusted. It checks exact task/digest/workflow/ref/commit binding, completed-success outcome, artifact ID and digest, artifact expiry, clock skew, current Dots worker ID and lease generation, and duplicate run delivery. The Dots API exposes `/v1/github/dispatch` only after Dots approval and `/v1/github/reconcile` only while the current fenced lease is valid. A successful reconciliation completes the Dots task with the verified evidence record.

The allowlisted `.github/workflows/heavenzfire-dots.yml` now accepts the exact task UUID, canonical task digest, source commit, idempotency key, and `review,test` capability list. It refuses a non-hardbake ref or a source commit that differs from `GITHUB_SHA`, runs the bounded test workflow, and uploads a seven-day `dots-evidence-<taskId>-<idempotencyKey>` artifact. The read-only API verifier checks the exact workflow run and artifact metadata. Its transport and credential provider remain injected; the local Dots server does not configure them automatically.

No live workflow dispatch or external GitHub mutation is performed by unit tests or by the current development session. LocalOrchestrator's independent trusted approval remains a separate gate for model execution; a Dots approval is not an Orchestrator approval.

## Worker inference and refinement ledger

Each opt-in Dots inference worker performs an initial inference and one bounded self-critique/refinement inference. The completion result is the refined output; the initial output and peer IDs remain bounded diagnostic metadata. The worker appends hashes and lengths—not prompts or responses—to `HF_DOTS_INFERENCE_LEDGER` (default `UnifiedField/Dots/state/dots-inference.jsonl`). Each record includes worker ID, model, phase, task ID, timestamp, latency, prompt/response SHA-256 hashes, and lengths. The file is fsync-backed and hash-chained.

The CI Dots arm matrix uses Ollama `qwen2.5:0.5b`; each of six arms performs an initial and refinement call. The evidence step verifies that more than four real arm inferences are measured and that the ledger contains the matching worker/model/phase records. Local Windows workers use Ollama loopback and select the smallest installed `heavenzfire*` or `qwen*` model through the existing PeerLink remote-worker launcher. A missing/blocked local Ollama remains explicit; unit-test transports are stubs and are never reported as real inference.

## Signed ledger checkpoints

The Dots owner CLI can create a signed Ed25519 checkpoint of the verified JSONL journal head and verify it against the current journal. Keep the checkpoint outside the repository and protect it with the owner's local state backup policy:

```powershell
node UnifiedField/Dots/dots-owner.cjs checkpoint $journalPath (Join-Path $env:LOCALAPPDATA 'HeavenzFire\\Dots\\checkpoints\\hardbake-head.json')
node UnifiedField/Dots/dots-owner.cjs verify-checkpoint $journalPath (Join-Path $env:LOCALAPPDATA 'HeavenzFire\\Dots\\checkpoints\\hardbake-head.json')
```

The checkpoint is a portable signed anchor, not an external timestamp authority. A separate trusted copy is still required for independent tamper evidence.
