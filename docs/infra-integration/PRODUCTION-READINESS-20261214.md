# Production readiness and evidence boundaries — 2026-12-14

This document records what is now implemented on the consolidated infrastructure branch, what CI can establish, and what remains unverified. It is intentionally not a claim of full production deployment.

## W1 — signed PeerLink task path and key lifecycle

### Implemented
- PeerLink hub validates a `TASK_PROPOSAL` Ed25519 envelope and binds the signed payload to the exact normalized task (task ID, idempotency key, type and payload).
- PeerLink client accepts an injected signer and acknowledges the signed packet only after the hub returns accepted/duplicate.
- Local orchestrator passes the signing and acknowledgement callbacks into the PeerLink client.
- `PeerLinkTaskSigner` persists outbound sequence, previous hash and a single pending packet descriptor. It stores only task ID and SHA-256 of the task, not prompt contents. A retry reconstructs the same deterministic Ed25519 packet; another task is blocked until acknowledgement.
- Hub `FileChainStore` durably fsyncs replay-chain records, hash-chains its journal, enforces one writer and fails closed on corruption/truncation.
- `PeerLinkKeyRegistry` stores public trust metadata and opaque OS key handles, supports rotation/revocation, and never persists private key bytes.
- `PeerLinkTrustStore` is read-only and reloads the trust registry on each packet verification so a running hub sees rotations/revocations.
- Windows `DPAPI CurrentUser` provider encrypts PKCS#8 Ed25519 private-key blobs at rest. Private key bytes are decrypted only in process memory for signing; DPAPI protects at rest, not against malware already running as the same Windows user.
- Dedicated Windows CI test covers DPAPI creation, signing, rotation and revocation; PeerLink tests cover hub ingress, outbox retry, idempotent retry and replay rejection.
- Startup failure paths now release the durable signer/key-registry locks and the hub replay-store lock rather than leaving a stale lock after a failed listen.

### Enablement contract
Set these on both the PeerLink hub and the local orchestrator:
- `HF_PEERLINK_REQUIRE_SIGNED_PACKETS=true`
- `HF_PEERLINK_KEY_REGISTRY_PATH=%LOCALAPPDATA%\\HeavenzFire\\PeerLink\\trusted-keys.json`
- `HF_PEERLINK_SENDER_ID=unified-field-orchestrator`
- `HF_PEERLINK_CHAIN_ID=heavenzfire-peerlink-controller`

On the orchestrator set `HF_ORCHESTRATOR_PROVIDER=peerlink`. The orchestrator creates the initial key if none exists and persists its outbound state at `%LOCALAPPDATA%\\HeavenzFire\\PeerLink\\outbound-state.json`. The hub stores inbound replay state at `%LOCALAPPDATA%\\HeavenzFire\\PeerLink\\replay-chain.jsonl` unless overridden by `HF_PEERLINK_REPLAY_STORE_PATH`.

Start the orchestrator once to provision the key registry before starting the hub in signed-required mode. The hub fails closed if the registry or replay store cannot be opened. A stale single-writer lock is not auto-broken; confirm the owning process is stopped before operator recovery.

### Operator rotation/revocation
Stop the orchestrator first so its registry writer lock is released. On Windows, use `node UnifiedField/PeerLink/peerlink-key-admin.cjs list`, `rotate`, or `revoke <keyId>`. Rotation immediately revokes the previous epoch; a pending outbox packet intentionally prevents automatic epoch reset. The hub's read-only trust store observes registry changes without restart. Restart the orchestrator after rotation; it will adopt the new epoch when no packet is pending.

### Still required
- Run the new Windows DPAPI workflow on a real ZDH/Windows installation and verify its LocalAppData ACLs under the intended account.
- The DPAPI provider is software-based CurrentUser protection, not TPM/HSM-backed attestation. Malware under the same user can invoke the provider.
- Root trust for the registry file still depends on local filesystem/user integrity. The checksum detects corruption, not a malicious rewrite by the same user.
- Key rotation is immediate revocation of the prior epoch; drain pending packets first. A pending packet from an old epoch intentionally blocks signer startup/use pending operator resolution.
- Multi-host trust distribution, certificate enrollment, recovery escrow, backup/restore of private-key material, and key compromise response procedures remain unimplemented.
- **Cross-file crash window remains:** the hub persists the signed packet's replay-chain acceptance before appending the queued task to its separate task journal. A process crash or journal write failure in that interval can consume the sender sequence without creating a recoverable task record. The durable sender outbox then retains its pending packet and blocks a new proposal. There is no automated reconciliation command for this state. Do not delete/reseed either journal to work around it; preserve both and resolve manually. A single transactional journal/WAL or tested idempotent recovery protocol plus crash-injection tests is required before claiming crash-safe proposal delivery.

## W3 — local voice consent and Digital Brain UI

### Implemented
- Digital Brain server proxies a strict allowlist of voice-service endpoints to loopback `127.0.0.1:8793`; it does not proxy arbitrary URLs.
- UI includes a local microphone button, browser confirmation prompt, challenge/authorization exchange, MediaRecorder capture, mono 16 kHz WAV conversion, local transcription, and Piper TTS playback when configured. Browser SpeechRecognition and speechSynthesis are disabled; there is no browser/platform speech fallback. If Piper is unavailable, spoken replies remain disabled.
- Voice service issues a 60-second one-use challenge and a 30-second one-use capture token. Header-only consent is rejected. The token is consumed on a successful authorization check.
- Voice transcription output remains non-authorizing: `actionAuthorization: not_granted`. Avatar movement from voice requires separate transcript review and explicit action confirmation.
- Capture failure paths stop microphone tracks, clear the one-use client token and recorder state, and close the temporary AudioContext. Browser SpeechRecognition and browser speechSynthesis fallbacks are disabled; spoken replies use local Piper only when configured.
- No network fallback is configured for Whisper.cpp/Piper adapters.

### Still required
- Install and pin Whisper.cpp/Piper binaries and model files on ZDH; verify model hashes, license, model provenance, offline behavior, latency and audio quality.
- Verify browser MediaRecorder/OfflineAudioContext behavior across supported browsers and Windows audio devices.
- Test the microphone permission lifecycle, tab close, cancellation, token expiry, device loss, and service restart.
- The UI's confirmation prompt is the user gesture; the loopback service cannot cryptographically prove a human was physically present. A same-user malware process remains outside this control.
- Phoneme-accurate lip sync, avatar viseme scheduling and full Digital Brain/Avatar Body conversational routing remain incomplete.

## W4 — egress routing coverage (explicitly incomplete)

The W4 module is a deny-by-default HTTPS request adapter with allowlist/DNS/redirect checks and privacy-minimized audit events. It is not yet an application-wide proxy or OS firewall.

| Application path | Current route | W4 coverage |
|---|---|---|
| PeerLink client to remote hub | Direct `fetch`; non-loopback URL requires HTTPS and redirects are rejected | **Not routed through W4** |
| PeerLink agent to local inference | Loopback inference endpoint | Local-only; no remote egress intended |
| Local orchestrator to gateway runtime | POST to local Gateway API at `127.0.0.1:18796`; upstream provider behavior is owned by that gateway | **Not proven to traverse W4** |
| Digital Brain inference | `127.0.0.1:11800` | Local-only |
| Digital Brain vision | `127.0.0.1:11802` | Local-only |
| Digital Brain Avatar Body | Loopback proxy to Avatar Body | Local-only |
| Digital Brain voice | Loopback proxy to `127.0.0.1:8793` | Local-only |
| Whisper.cpp/Piper | Local child processes with constrained environment | Local-only; no network fallback |

The W4 adapter currently does not forward POST bodies, so it cannot transparently proxy inference requests. `HF_EGRESS_STRICT_LOCAL_ONLY=true` now blocks the audited remote PeerLink client/agent routes, non-loopback PeerLink hub binds, external Gemini and Bing search, public URL monitoring, remote Termux backends, non-loopback OpenAI-compatible/Ollama endpoints, the external orchestrator gateway provider, and all W4 adapter requests. This is a fail-closed application policy, not a proxy and not an OS firewall. Strict local-only mode is opt-in, not enabled by default; deployment must set `HF_EGRESS_STRICT_LOCAL_ONLY=true` for every relevant process and verify it at runtime. Static browser resources, service-worker-forwarded requests, extensions, plugins and unrelated OS processes are not fully covered. Do not claim all application egress is mediated. Remaining work: authenticated loopback forwarder, explicit per-app/per-host policy, bounded POST body handling without body logging, request/response limits, DNS pinning, redirect reauthorization, TLS validation, cancellation/timeouts, and integration tests proving every actual network call site is routed or explicitly classified local-only. OS firewall enforcement remains separate.

## G6 — worker scale

- Existing process-level synthetic worker pilot and 100-process validation remain the current measured evidence.
- The PeerLink end-to-end signed-task test now covers one hub, one trust store, one durable signer and sequential signed task acceptance.
- Added an opt-in real Ollama benchmark harness: `node UnifiedField/PeerLink/ollama-worker-benchmark.cjs`. It probes the already-installed local model, sends a synthetic prompt to loopback only, performs no model pull, stores no prompt/output, and reports latency percentiles, task throughput, generated tokens/sec, errors and process RSS. It is covered by mock transport tests; no real ZDH inference run has yet been executed.
- No real LLM throughput benchmark result, model-serving capacity result, multi-host consensus, network-partition recovery, 1,000-agent deployment, or ZDH hardware measurement is currently verified. The harness enables that measurement but does not supply it. Synthetic worker completion is not equivalent to useful model work.

## G7 — companion safety runtime integration

- Avatar Body movement now passes through a deterministic runtime gate. Physical actuation is always denied; simulated movement requires explicit user confirmation; voice-originated movement additionally requires transcript review; ended sessions and unknown actions are denied.
- Dashboard pointer/keyboard/home input grants a short five-second movement-confirmation window. Background animation does not create confirmation.
- Voice capture has a separate one-use consent token, and transcription does not authorize actions.

Still incomplete: full G7 Python policy parity/integration into every conversation, tool, agent and avatar path; identity/age policy; session termination propagation; adversarial multi-turn testing; real actuator safety interlocks. The current `userConfirmed` flag is an application-level UI signal, not a cryptographically authenticated human gesture; another process running as the same local user can spoof loopback requests. No physical device is connected or authorized.

## G8 — archive integrity, authorship, trusted time and restore

- Archive v1.1 can now verify an archive before restoring files into a new destination. Restore uses a staging directory, exclusive file creation, owner-only permissions where supported, fsync, and an atomic directory rename; existing destinations are not overwritten.
- Detached archive attestations bind SHA-256, SHA-512 and byte length to an Ed25519 signer/key ID. Verification requires an explicitly trusted, non-revoked public key.
- Added `tools/archive-attestation-cli.cjs sign <archive>` and `verify <archive> [attestation]`. Signing uses the same Windows DPAPI-backed key registry as PeerLink; stop the orchestrator first to release the registry writer lock. Verification reads the public trust registry without opening private key material. The CLI reports `trustedTime=false` until a real trusted timestamp token is verified.
- A timestamp-token verifier callback is supported. Without a trusted timestamp authority verifier, `created_at` remains self-asserted and trusted time is reported false. The current test token is test-only, not an RFC 3161 authority.
- The DPAPI CLI currently emits no timestamp token and explicitly reports `trustedTime: false`. `authorshipVerified` is key-level proof (the signature matches a public key in the trusted local registry); `signerId` is not independently bound to a verified human or legal entity. PKI/certificate enrollment and trusted identity distribution remain absent.
- The private key is protected by Windows DPAPI CurrentUser, not TPM/HSM hardware isolation. A process running as the same Windows user can potentially invoke the signing provider. The trust-registry JSON is not yet authenticated by a separately pinned root signature; registry integrity currently depends on local account/filesystem protections. Same-user compromise and trust-root substitution are not solved.
- Local archive restore tests are not proof of an offsite backup or disaster-recovery exercise. Still required: real independent restore to a separate machine, backup key escrow/recovery, trusted public-key distribution, a real RFC 3161/TSA or equivalent timestamp authority and verification, retention policy, and tamper-evident external anchoring.

## W5 — pediatric oncology fund audit evidence

- Addendum 5 now cites the 54-page PHPA 4126/BPM059686 RFA and Notice of Availability. The controlling document states January 29, 2027, 2:00 p.m. Eastern; the third-party February 19 listing conflicts with the RFA.
- RFA primary controls include separate grantee accounts, transaction-level records, invoices, signed final financial expenditure reports, refunds of unspent funds, three-year audit/record retention, and a 60-day unspent-fund return after termination.
- The RFA prohibits using this research fund for community-based support services or unrelated individual treatment; it is not a family-relief fund.
- Still unresolved: MDH annual statutory report, Commission Meeting #14 minutes, final eMMA addenda/version history, actual Fund cash/appropriation ledger, award register and executed agreements once issued, Parker Project FY2025 original Part IX/Schedule I/Schedule O inspection, Sarah's Fight for HOPE FY2026 final wind-down/distribution records, and direct assistance funnel data.
- No organization, hospital, agency, official or individual was contacted. No applicant-level or patient data was collected.

## Outcome measurement boundary

Software tests measure code behavior, not patient outcomes. No evidence currently supports a claim that children are safer, families are happier, treatment access improved, or financial burden fell. Future measures must be independently collected, privacy-minimized and reported with denominators, baseline, timeframe, missingness and adverse outcomes.

## Repository automation risk — independently inspected on current `main`

The legacy `.github/workflows/heavenzfire-autonomous-worker.yml` on `main` remains enabled, runs on a six-hour schedule and PR opened/synchronize/reopened events, has `contents: write` and `pull-requests: write`, promotes drafts to ready, and directly invokes `gh pr merge` for PRs it sees as `CLEAN`. The worker does **not** query CI conclusions or review approvals in its script; whether branch protection independently blocks a merge was not established in this audit.

Snapshot at 2026-12-14T03:03Z:
- 35 open PRs were listed; all 35 were authored by `HeavenzFire`.
- 29 were non-draft. Among those, PR #335 (Browser Fabric local MCP) was `clean`, non-draft, based on `main`, and did not change the worker workflow file. It is therefore directly exposed to the scheduled worker's current rules. This is a bot-driven merge risk, not GitHub's native per-PR auto-merge setting.
- PRs #309, #240, #193, #156 and #152 were mergeable at the REST `mergeable=true` level but had `mergeable_state=unstable`; the worker should skip them while they remain unstable.
- Six draft PRs (#313, #303, #300, #297, #296 and #294) all changed the worker workflow file and are excluded by the worker's changed-file guard even though several were otherwise `clean`.
- PR #334 also changes the worker workflow file, so the old worker's self-protection excludes #334 while that path remains in its diff.

This is a point-in-time inventory, not a permanent guarantee. Recheck the live open-PR set, merge state, changed-file list and branch protection immediately before any release decision. The replacement read-only auditor exists on the #334 branch but does not replace the active workflow on `main` until an authorized change reaches the default branch. No merge or direct write to `main` was performed.


## PR #334 claim reconciliation — 2026-12-14T03:08Z

- Live PR metadata: #334 is open and unmerged; head `e3ed1354e7ec33b29ac267529fb9b087c3be5b61`; base SHA `09ff03faaa0ce58ffa65e756b92447a32289d3a6`; 190 commits; 77 changed files; +5,312 / -228. GitHub reports `mergeable=true` but `mergeable_state=unstable`. The branch compare is diverged: 190 ahead, 6 behind `main`. The six commits on `main` since the PR base are add/revert history whose net tree diff from the base is zero files; this explains history divergence but does not turn pending checks into passes.
- The PR description's “3 commits / 24 paths / clean” and head `4854a54b6be60b2e2e099304c4868737c8ad90d6` are stale.
- Independently queried the ten workflow run IDs listed in that PR description. All ten did conclude `success`, but every one ran against the **old** SHA `4854a54b6be60b2e2e099304c4868737c8ad90d6`. They are valid historical results, not evidence for the current head.
- The current code-bearing head `e3ed1354e7ec33b29ac267529fb9b087c3be5b61` has 20 pull-request workflow runs: 19 `queued` and one `pending` at the last poll; zero current-head runs had concluded `success` or `failure`. The subsequent documentation-only commits did not create new code-test runs.
- Therefore the PR description's statement that all ten “current-head” runs passed and that no queued/cancelled jobs remain is false for the present head. Treat the PR body as stale release metadata. It was not edited because this workstream was constrained against unapproved posts/updates to PR discussion content.
