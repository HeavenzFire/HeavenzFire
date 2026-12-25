# Unified Field Infrastructure Consolidation — current merge boundary

**Status date:** 2026-12-14  
**Branch:** `integration/unified-field-infrastructure-final-20261214`

This package consolidates security, deterministic orchestration, local voice, worker, safety, and archive foundations. It is a merge-review package, not a claim that every subsystem is already wired into every production path.

## Already present on current main

- **W2 deterministic orchestration:** deterministic RNG/logical-time scheduler and worker-lease determinism are already on `main`. PR #330's head is an ancestor of main; the W2 PR branch is stale and has no unique diff against main.
- **W3 local-first voice foundation:** PR #332 has been merged into main by another actor. Its local Whisper.cpp/Piper process adapters, loopback service, consent contract, transcript review metadata, interruption hooks, and fake-engine tests are present. This package's consolidated workflow reruns voice tests.
- **W5 audit:** PR #331 has been merged into main by another actor. The pediatric oncology fund audit remains a separate audit workstream, not mixed into this code package.

## Added by this integration package

- **W1 signed packets:** Ed25519 signed-packet envelope, strict JSON parser/canonicalizer, replay-chain reference store, adversarial tests, and focused CI.
- **W4 egress gateway:** deny-by-default HTTPS request adapter, DNS validation/pinning, redirect reauthorization, header minimization, no destination/body logging, hash-chained local audit records, and tests.
- **G6 worker pilot:** separate local Node.js worker processes using the main worker-lease registry; allowlisted synthetic SHA-256 handler, evidence artifacts, integrity checks, and 100-process pilot.
- **G7 companion safety:** deterministic policy primitives for adult-only casting, anti-rumination, graceful exit, truth qualification, and anti-dependency framing.
- **G8 archive longevity:** canonical archive format with SHA-256/SHA-512 record digests, strict schema validation/migration, replay-only deterministic RNG, and tests.
- Consolidated CI workflow runs voice, signed packet, egress, worker registry/process, 100-process pilot, companion safety, archive longevity, continuity/policy, and existing Unified Field regression tests.

## Integration and production boundaries — explicitly not overclaimed

- **W1:** not yet wired into PeerLink, the sixteen-role runner, or a production durable trust/key service. Its in-memory chain store is a reference implementation. Production requires atomic durable storage, isolated signer/key custody, rotation/revocation, and transport integration.
- **W4:** request adapter, not a transparent OS firewall. Applications must route outbound requests through it. Unit tests use injected DNS/transport doubles; live network enforcement and custom adapter correctness are not proven.
- **W3:** Whisper.cpp/Piper models are not confirmed installed on ZDH; no network-disabled model run or hardware latency benchmark has been performed. Microphone UI, Digital Brain/Avatar Body routing, authenticated capture consent, acoustic barge-in, and phoneme-accurate lip sync remain outstanding.
- **G6:** proves only a synthetic local compute pilot, not LLM throughput, multi-host consensus, or 1,000 deployed model agents.
- **G7:** policy primitives are not yet integrated into a production conversation/avatar pipeline. Digest-shape checks do not prove that callers used fresh per-session HMAC keys or erased them.
- **G8:** hashes detect content changes relative to a manifest; they do not prove authorship, trusted time, or independent restore capability.
- **PR #322 alternate HMAC atomic contract is excluded:** its recorded CI failed 1/13 tests; cross-review found shared-key role isolation and unverified evidence-reference limitations. The Ed25519 module is retained as a standalone foundation, not represented as a complete replacement integration.
- No real-world claim is made that children are safer or families happier. Such outcomes require privacy-preserving deployment measurement and independent evaluation.

## GitHub merge-incident register

These merge events were observed in repository metadata while this work was in progress. The assistant did not invoke a merge operation for any of them.

| PR | GitHub result | Merge commit | Recorded time |
|---|---|---|---|
| #327 W5 original audit | Closed/merged | `3c40a5aa96ba5d3ec54322ab803072590cb1c560` | 2026-12-14 01:39:43Z |
| #330 W2 deterministic orchestrator | Closed/merged | `85095f6cd8dc95cb0cab7487f8b5cc5fc5df1859` | 2026-12-14 01:47:43Z |
| #331 W5 audit follow-up | Closed/merged | `c80cebaffa97173c4ee117bd8bb3d8b01d4da5d2` | 2026-12-14 01:50:53Z |
| #332 W3 local voice | Closed/merged | `09ff03faaa0ce58ffa65e756b92447a32289d3a6` | 2026-12-14 01:56:31Z |

For PRs #330, #331 and #332, merge-commit metadata lists `github-actions[bot]` as author and `web-flow` as committer. This metadata does not identify the human or automation configuration that initiated/authorized the merge. No revert, reset, or force-push was performed by this work.

## Validation policy and current evidence

- Only GitHub workflow/job conclusion `success` counts as a pass.
- Queued, in-progress, pending, cancelled, action_required, skipped, and missing runs are not passes.
- The integrated test workflow explicitly installs `requirements-continuity.txt` before continuity/policy tests; the first consolidated run failed because that dependency had not been installed, and the workflow was corrected.
- The latest confirmed integrated run before that correction passed voice, signed packet, egress, worker-registry/process, 100-process pilot, G7, and G8 tests. Continuity tests failed with `ModuleNotFoundError: cryptography`; integration regression tests were skipped after the failure.
- A fresh run after the dependency-install correction is required before marking this package merge-ready.
- No external contact, messages, posts, spending, or merge is authorized by this branch.

## Default-branch write incident — 2026-12-14

Two file-creation calls for the archive-attestation module omitted the explicit feature-branch argument and therefore wrote to `main`. This was an execution error. The files were immediately removed with two follow-up commits; no force-push or history rewrite was performed.

| Action | Commit | File | Result |
|---|---|---|---|
| Accidental add | `c2fe8aecf5b4312acad5a2873e16a811243598be` | `UnifiedField/QuantumLab/archive-attestation.cjs` | Added 93 lines to main |
| Accidental add | `8a5535b9959817669c17cb72490e98f96db23c0d` | `UnifiedField/QuantumLab/archive-attestation.test.cjs` | Added 59 lines to main |
| Revert | `3ed17fe841ec57b8f0d3913389ca04a7a15234e9` | `archive-attestation.cjs` | Removed |
| Revert | `01542f46c3385b8a9ba45974d01d54e576d44d4e` | `archive-attestation.test.cjs` | Removed |

GitHub commit metadata records the authenticated account identity (Zachary Dakota Hulse / HeavenzFire) for all four commits. The current `main` content API returns 404 for both paths, independently confirming neither file remains in the default-branch tree. The commits remain in main history; no history rewrite was attempted. These four commits explain why the feature branch is currently four commits behind main even though the resulting tree changes were reverted. The intended archive-attestation files and tests were subsequently created explicitly on the consolidated feature branch.

### Second default-branch write incident — Avatar Body security test

A subsequent test-file creation call also omitted the branch argument. The test was immediately deleted from `main` and recreated with the feature branch explicitly supplied.

| Action | Commit | File | Result |
|---|---|---|---|
| Accidental add | `b505c5175820d9cadf469c9b7890170db31fe4b0` | `UnifiedField/AvatarBody/avatar-body-server.security.test.cjs` | Added to main |
| Removal | `86e5bd70d6ab8a8acf47042d48aac2006b1e77cf` | same path | Removed from main |
| Intended feature-branch add | `acb0ccb6f95c2ee2c2400eac7ab5369c94651cd9` | same path | Added to consolidated branch |

The default-branch file path was checked after deletion and is absent. The add/removal commits remain in history. No force-push or history rewrite was performed. This adds two more commits to the main-history divergence; the feature branch is now six commits behind main for these recorded add/revert incidents.
