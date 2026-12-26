# GPT Master MVP Roadmap

## Phase 0 — Repository integration baseline

- [ ] Inventory source branches, exact heads, divergence, changed files, workflows, jobs, and test evidence.
- [ ] Keep this product on a dedicated feature branch.
- [ ] Select source files by review; do not merge source branches wholesale.
- [ ] Resolve the 11800 versus 11820 gateway ownership/documentation conflict.
- [ ] Record every imported file's source branch, commit, and blob SHA.

**Exit:** architecture and dependency graph are reviewed; all source claims are classified VERIFIED, INFERRED, or UNKNOWN.

## Phase 1 — Secure gateway

- [ ] Make 11800 the only caller-facing inference endpoint.
- [ ] Add pairing, revocation, origin/host checks, and request authentication.
- [ ] Add model/provider discovery and explicit capability declarations.
- [ ] Add streaming and bounded request validation.
- [ ] Route Ollama and llama.cpp through adapters.
- [ ] Remove direct orchestrator calls to backend ports.
- [ ] Add explicit local-only and remote-allowed policy.
- [ ] Ensure no automatic paid or cloud fallback.

**Exit:** authenticated loopback integration tests pass; local-only mode demonstrates zero remote egress.

## Phase 2 — Chrome extension

- [ ] Create a dedicated Manifest V3 package under `products/gpt-master/extension/`.
- [ ] Build side panel: conversation, model selection, provider mode, task queue, settings.
- [ ] Add gateway pairing and health view.
- [ ] Add model discovery and chat streaming.
- [ ] Add local conversation persistence and export.
- [ ] Use minimal permissions and no content script by default.
- [ ] Add extension unit tests and unpacked-install instructions.

**Exit:** extension installs, pairs, discovers a local model, completes a chat, restarts cleanly, and works offline.

## Phase 3 — Durable orchestration

- [ ] Reuse the existing worker lease registry after exact-source review.
- [ ] Replace or extend the simple task JSONL ledger with a cryptographically hash-chained event ledger.
- [ ] Add stable idempotency keys, lease expiry, heartbeat, dead-letter state, and bounded retries.
- [ ] Add reconnect reconciliation with conflict preservation.
- [ ] Bind approvals to action digest, target, task, expiry, and one-time nonce.
- [ ] Route all inference through 11800.

**Exit:** crash/restart, duplicate dispatch, expired lease, stale worker, tamper, and reconnect tests pass.

## Phase 4 — Browser and repository tools

- [ ] Integrate BrowserPlatform only after auth, origin validation, SSRF controls, and permission review.
- [ ] Expose read-only page inspection first.
- [ ] Require per-action approval for navigation, form submission, file access, and other mutations.
- [ ] Add GitHub read-only inspection first; write operations remain branch-scoped and individually approved.
- [ ] Record exact targets and action arguments in the evidence ledger.

**Exit:** negative tests prove out-of-scope sites, paths, branches, and actions are rejected.

## Phase 5 — Creation and memory

- [ ] Add document and code artifact workflows.
- [ ] Add image/video adapters only when a local or user-selected provider is configured.
- [ ] Add user-controlled memory retention, export, and recovery.
- [ ] Add encrypted local storage with OS-backed key protection.
- [ ] Add offline queue and explicit opt-in sync.

**Exit:** offline artifact workflow, export/import, retention, and recovery tests pass.

## Phase 6 — Assurance and release candidate

- [ ] Threat model and security review.
- [ ] Dependency and secret scans.
- [ ] Permission and network egress review.
- [ ] Exact-head CI and independent test report.
- [ ] Reproducible package and checksum.
- [ ] User installation guide and rollback procedure.
- [ ] UK public-sector/CNI gap assessment where applicable.

**Exit:** all release-blocking tests pass, no critical/high unresolved issues, and owner approves the release candidate.

## Phase 7 — Release

- [ ] Build locally installable ZIP/package.
- [ ] Verify package contents and SHA-256.
- [ ] Test clean installation and upgrade/rollback.
- [ ] Prepare release notes with measured evidence and known limitations.
- [ ] Obtain explicit owner approval before any public posting or store submission.

## Launch claim threshold

The MVP may be called "installable" only after a real package is built and clean-installed. It may be called "tested" only with exact commands and measured results. It may be called "secure" only within a named scope and supported by independent review. No public launch is authorized by this roadmap.
