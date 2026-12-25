# Production readiness and evidence boundaries — 2026-12-14

This document records what is now implemented on the consolidated infrastructure branch, what CI can establish, and what remains unverified. It is intentionally not a claim of full production deployment.

## W1 — signed PeerLink task path and key lifecycle

### Implemented
- PeerLink hub validates a `TASK_PROPOSAL` Ed25519 envelope and binds the signed payload to the exact normalized task (task ID, idempotency key, type and payload).
- PeerLink client accepts an injected signer and acknowledges the signed packet only after the hub returns accepted/duplicate.
- Local orchestrator passes the signing and acknowledgement callbacks into the PeerLink client.
- `PeerLinkTaskSigner` persists outbound sequence, previous hash and a single pending packet descriptor. It stores only task ID and SHA-256 of the task, not prompt contents. A retry reconstructs the same deterministic Ed25519 packet; another task is blocked until acknowledgement.
- Hub `FileChainStore` durably fsyncs replay-chain records, hash-chains its journal, enforces one writer and fails closed on corruption/truncation. The task journal is fsynced before the replay-chain store commits a signed packet. If the replay-store append fails after the task journal write, the task remains durably queued with an explicit reconciliation-pending response and health reports 503. The journal retains signed packet metadata and task-payload binding; restart recovery re-verifies signatures and rebuilds the replay chain before the hub begins listening. Compacted snapshots retain signed-packet metadata and re-verify it during restore.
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
- **Cross-file recovery is journal-first, not a cross-file transaction:** the task event is fsynced before the replay-store append. If the replay-store write/fsync fails, the hub returns a reconciliation-pending response, leaves health degraded at 503, and blocks further task intake and snapshot compaction. On restart, the signed task journal is revalidated and the replay chain is rebuilt before listening. Retain both files during recovery and do not manually delete/reseed either. Required follow-up evidence is CI coverage for snapshot-compaction/restart and injected failures at every write/fsync/close boundary; a single transactional WAL remains a possible stronger design.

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

- Avatar Body movement now passes through a deterministic runtime gate. Physical actuation is always denied; emulated movement requires explicit user confirmation; voice-originated movement additionally requires transcript review; ended sessions and unknown actions are denied.
- Server-side movement requests require explicit `userConfirmed: true`; voice-originated requests additionally require `transcriptReviewed: true`. The service does not implement a five-second confirmation lease. These are application-level request fields, not cryptographically authenticated human gestures.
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


## PR #334 claim reconciliation — historical snapshot 2026-12-14T03:08Z (superseded by Addendum 2)

- Live PR metadata: #334 is open and unmerged; head `e3ed1354e7ec33b29ac267529fb9b087c3be5b61`; base SHA `09ff03faaa0ce58ffa65e756b92447a32289d3a6`; 190 commits; 77 changed files; +5,312 / -228. GitHub reports `mergeable=true` but `mergeable_state=unstable`. The branch compare is diverged: 190 ahead, 6 behind `main`. The six commits on `main` since the PR base are add/revert history whose net tree diff from the base is zero files; this explains history divergence but does not turn pending checks into passes.
- The PR description's “3 commits / 24 paths / clean” and head `4854a54b6be60b2e2e099304c4868737c8ad90d6` are stale.
- Independently queried the ten workflow run IDs listed in that PR description. All ten did conclude `success`, but every one ran against the **old** SHA `4854a54b6be60b2e2e099304c4868737c8ad90d6`. They are valid historical results, not evidence for the current head.
- The current code-bearing head `e3ed1354e7ec33b29ac267529fb9b087c3be5b61` has 20 pull-request workflow runs: 19 `queued` and one `pending` at the last poll; zero current-head runs had concluded `success` or `failure`. The subsequent documentation-only commits did not create new code-test runs.
- Therefore the PR description's statement that all ten “current-head” runs passed and that no queued/cancelled jobs remain is false for the present head. Treat the PR body as stale release metadata. It was not edited because this workstream was constrained against unapproved posts/updates to PR discussion content.

## Addendum 2 — independent PR, workflow, fragment and automation-risk reconciliation

**GitHub state rechecked 2026-12-14 03:19 UTC**
- PR #334 is open and unmerged; current head is `e5b3c98c9886cbbd110af433ecb2d70a50a03d9c`; branch is `integration/unified-field-infrastructure-final-20261214`.
- PR #334 is currently **draft**. GitHub's boolean mergeability field is `true`, but the authoritative merge-state string is `unstable`; do not describe it as clean or ready.
- Compare against `main`: 201 commits ahead, 6 behind, 77 changed files. The diff includes W1 signed packet/key-registry/DPAPI/task-signer and PeerLink/LocalOrchestrator integration; W4 adapter plus strict-local-only gates and route tests; W3 local voice/UI/service tests; G6 fleet pilot and Ollama benchmark harness; G7 runtime gate and policy tests; G8 archive format, restore tests, attestation CLI; W5 audit addenda; and the read-only auditor workflow replacing the old merge worker in the PR diff.
- The PR description remains stale: it says head `4854a54b6be60b2e2e099304c4868737c8ad90d6`, 3 commits/24 paths, clean, and all ten runs are current-head. The body was not edited.

### The ten named historical workflow runs

Each of the ten run IDs listed in the PR description was independently fetched from GitHub's Actions API and its job list was checked. **All ten concluded success**, but all ten ran against the same old head `4854a54b6be60b2e2e099304c4868737c8ad90d6`, not the current PR head:

| Run ID | Workflow | Conclusion |
|---|---|---|
| 49196146704 | Unified Field integration (including Windows PowerShell parse) | success |
| 49196146745 | CodeQL Security Analysis | success |
| 49196146739 | G6 process-level worker pilot | success |
| 49196146742 | Egress Gateway Tests | success |
| 49196146714 | Signed Packet Authentication | success |
| 49196146680 | G7 companion safety | success |
| 49196146755 | Archive Longevity (six OS/Python matrix jobs) | success |
| 49196146686 | Unified Field task inbox | success |
| 49196146678 | Dashboard and local worker checks | success |
| 49196146700 | Read-only PR status auditor | success |

This resolves the **historical run conclusions**, not current-head verification. For current head `e5b3c98c9886cbbd110af433ecb2d70a50a03d9c`, GitHub reports 20 PR workflow runs: 19 queued and one pending at the last poll; no current-head run had completed. The Windows DPAPI CLI test was newly added to the Windows job and is awaiting that run. Queued/pending are not passes.

### Fragment cleanup cross-check

The prior workstream PRs were independently checked:
- Closed without merge: #317 (G6 pilot), #318 (G8 archive), #319 (G7 safety), #322 (alternate packet-clock contract), #328 (W4 gateway), #329 (Ed25519 packet authentication), and #333 (earlier consolidated infrastructure attempt).
- Merged: #327 (original W5 audit), #330 (W2 deterministic orchestration), #331 (W5 follow-up), and #332 (W3 local voice).
- Current #334's 77-file diff contains the concrete W1/W4/G6/G7/G8 implementations and their tests/workflows; W2 and W3 foundations are already in `main`, with W3 changes also extended in this diff. Thus the old fragment PRs are not left open, but the consolidated package is **not yet verified merge-ready** because the current head is draft/unstable and its CI is queued.

### PR #335 scheduled auto-merge exposure

- PR #335 remains open, unmerged, ready for review, and GitHub currently reports `mergeable_state=clean`; native `auto_merge` is null.
- It does not change `.github/workflows/heavenzfire-autonomous-worker.yml`, so it is not protected by the workflow's “skip PRs touching this workflow” guard.
- The legacy workflow run `49197233492` was fetched with its full job log. It has `contents: write` and `pull-requests: write`, runs every six hours, marked #335 ready for review, then skipped it only because its live state was `UNSTABLE` at that time. It did not merge #335.
- Because #335 is now clean, a later scheduled run can select and merge it if it remains open and eligible. No native auto-merge is enabled, but the repository automation can merge it without a new human action. No change was made to #335 or to `main`; #334's workflow-file change remains in its diff.

### Production limits still binding

- **W1:** DPAPI CurrentUser custody, key rotation/revocation, signed task outbox and hub replay checks are implemented. DPAPI protects key material at rest, not against same-user malware. Current-head Windows tests are still queued; production multi-host key enrollment, operational recovery and independent restore of the key registry are not demonstrated.
- **W3:** local voice UI, one-use consent, local STT/TTS route and browser/cloud speech fallback removal are implemented. Whisper.cpp/Piper models and binaries are not verified installed on ZDH; no device/browser/audio acceptance run is evidenced.
- **W4:** strict-local-only is an opt-in deny gate on inspected code paths, not an application-wide proxy or OS firewall. The adapter still does not forward POST bodies. The actual network egress coverage matrix remains partial.
- **G6:** the 100-process synthetic pilot and mock-tested Ollama benchmark harness exist; no real ZDH inference benchmark, multi-host/network partition test, or production-scale LLM worker result exists.
- **G7:** deterministic simulation gate denies physical actuation, but full Python/runtime parity and all-path integration are incomplete. The UI confirmation flag is not a cryptographically authenticated human gesture; same-user process spoofing remains possible.
- **G8:** archive hash integrity, restore staging and Ed25519 local-key attestation exist. The CLI correctly reports `trustedTime=false`; no RFC 3161 trusted timestamp, identity PKI, TPM/HSM custody or independent disaster-recovery exercise is established.
- **W5:** Addendum 7 adds Sarah FY2025 line-level classification and USM/UMMS internal research preselection evidence. Sarah FY2026 wind-down disposition, Maryland 2026 statutory report/ledger, Meeting #14 minutes, live eMMA addenda, and Parker FY2025 original Part IX/Schedule I/Schedule O remain open.


## Addendum 3 — current integration state and replay-journal durability hardening

**GitHub snapshot: 2026-12-14 03:46 UTC.** This addendum records the observed state of the integration branch; queued checks are not passes.

### PR #334 branch reconciliation

- Repository: `HeavenzFire/HeavenzFire`.
- Branch: `integration/unified-field-infrastructure-final-20261214`.
- Code-bearing head at this snapshot: `7f0fd5dbeab7a9d90b271d2f80a00c402f6cc4de`.
- PR #334 remains open, draft, and unmerged; base is `main`, base SHA `09ff03faaa0ce58ffa65e756b92447a32289d3a6`.
- GitHub compare reports 217 commits ahead, 6 behind, 77 changed paths, with a diverged history. The branch must not be described as clean or merge-ready.
- A documentation-only W5 audit commit and the two W1 hardening commits are on this branch. No direct-to-main commit, merge, reset, or force-push was made.

### W1 — uncertain append/fsync outcome

Source review identified a durability ambiguity in `FileChainStore.accept()`: after a successful append followed by an `fsync` failure, the old implementation rolled back its in-memory chain head but left the store writable. The on-disk append outcome could be uncertain; retrying in the same process could create a duplicate or broken hash chain.

The branch now:
- marks the file-backed replay store poisoned after any append/fsync/close-path error;
- rejects further acceptance while poisoned (`file_chain_store_poisoned`) and makes `canAccept()` return false;
- requires closing and reopening the journal so startup replay, rather than stale in-memory state, determines whether the complete record persisted.

A regression test injects an `fsync` failure after the append, asserts that the store refuses a retry, then reopens the journal and checks that a complete persisted record is recognized. The test is present in `UnifiedField/QuantumLab/signed-packet-auth.test.cjs`; **execution is pending CI**. This hardening does not prove power-loss durability on every filesystem or storage device.

### Exact-head CI evidence

For code-bearing commit `7f0fd5dbeab7a9d90b271d2f80a00c402f6cc4de`, the latest GitHub Actions query returned 20 PR workflow runs: **18 queued and 2 pending; zero completed successes and zero completed failures at the query time**. These are not test passes. The previous ten successful run IDs in the PR description were executed against obsolete commit `4854a54b6be60b2e2e099304c4868737c8ad90d6` and do not validate this head. The subsequent documentation-only commit does not change the code under test.

### W5 — Maryland Pediatric Cancer Fund report requirement

W5 Addendum 8 records the current statute's requirement for an annual §20-120 report by August 31, including a detailed accounting of Fund use, and distinguishes it from the separate §20-117 Maryland Cancer Fund report. The 2026 §20-120 report itself and the underlying appropriation/cash ledger remain unverified. No finding of diversion or noncompliance is made.

### PR #335 automation exposure remains active

The legacy workflow on `main` still has `contents: write` and `pull-requests: write`, runs every six hours, and contains `gh pr ready` and `gh pr merge`. Its run `49197233492` explicitly marked PR #335 ready and then skipped it because GitHub reported `UNSTABLE`; #335 does not change the workflow file and is not excluded by its self-protection rule. If #335 later becomes `CLEAN` while open, a future run may merge it without a new human action. The read-only replacement exists only in PR #334 until Zach authorizes integration. No changes were made to #335 or `main`; the automation risk is reported, not neutralized.
