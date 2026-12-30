# GitHub Actions runner debug and release-gate runbook

**Status:** PRE-PRODUCTION / OPERATIONAL DRAFT
**Repository:** `HeavenzFire/HeavenzFire`
**Target branch:** `hardbake/local-orchestrator-dots`
**Evidence SHA:** `d7b32722821d7b66be6d79c7ab44cfe6e7897c75`
**Historical PR:** #792 (merged; this does not imply release approval)

## 1. Scope and safety

This runbook covers CI diagnosis and evidence collection only. Do not push to `main`, create commits solely to trigger green checks, alter branch protections, bypass required checks, expose credentials, or use real-person data. Prefer inspection and reruns of the existing exact-SHA runs. A rerun is not proof until its jobs actually complete and its artifacts are inspected.

The safeguarding consensus evaluator is a pure policy module. Run its syntax check and tests against the exact candidate SHA; these tests do not establish live integration, signer identity, process isolation, legal authority, or dispatch capability.

## 2. Exact-SHA run inventory

| Gate | Run ID | Required evidence |
|---|---:|---|
| Native Core | `52675361040` | Completed test jobs and signed-green-receipt job/artifact |
| Dots Cascade 10000 | `52675361000` | All wave jobs complete; aggregate proof and counts |
| Production freeze | `52675360986` | Full regression, whitespace, scoped secret scan, loopback probe, signed receipt and attestations |
| Live inference | `52675360985` | Runtime/model identity, inference count, supplied result count, token count, latency, throughput, signed receipt |
| InferenceMesh licensing | `52675360974` | Scope-specific license evidence and rights disposition |

Always verify the workflow run's `head_sha` equals the target SHA before using it as evidence. Historical Freeze #591 and Cascade #102 were not independently recovered in the prior collection; do not substitute them or infer their status.

## 3. Runner inventory and queue triage

For each queued job, record: workflow/run ID, job ID/name, `status`, `conclusion`, `runner_name`, `runner_group_name`, `labels`, `started_at`, and `completed_at` where exposed.

1. Determine whether the job requests GitHub-hosted or self-hosted runners from its `runs-on` declaration.
2. For self-hosted jobs, confirm the expected runner is registered, online, idle, and carries every required label. Verify the runner service/daemon and its connectivity using the approved host administration path.
3. For GitHub-hosted jobs, inspect organization/repository Actions policy, concurrency, service status, and any quota/billing hold using an authorized administrator. Do not assume a billing issue without evidence.
4. Inspect workflow-level and job-level `concurrency` groups. Check for stale in-progress runs holding a group and for cancellation behavior that could terminate independent evidence jobs.
5. Record the exact blocker and owner. Do not change runner labels, permissions, or concurrency policy as an ad-hoc workaround without review.

## 4. Safe collection commands

The following GitHub CLI examples are read-only unless explicitly marked rerun. Authenticate through the approved local credential helper; never paste tokens into commands or logs.

```bash
REPO=HeavenzFire/HeavenzFire
SHA=d7b32722821d7b66be6d79c7ab44cfe6e7897c75

# Confirm branch and commit
gh api repos/$REPO/git/ref/heads/hardbake/local-orchestrator-dots
gh api repos/$REPO/commits/$SHA --jq '{sha: .sha, tree: .commit.tree.sha, parents: [.parents[].sha]}'

# Run the pure safeguarding consensus policy tests (synthetic fixtures only)
node --check src/safeguarding/consensus-authority.cjs
node --test src/safeguarding/consensus-authority.test.cjs

# Inspect each exact run (repeat with each run ID above)
gh run view 52675361040 --repo "$REPO" --json databaseId,headSha,status,conclusion,jobs,url
gh run view 52675361000 --repo "$REPO" --json databaseId,headSha,status,conclusion,jobs,url
gh run view 52675360986 --repo "$REPO" --json databaseId,headSha,status,conclusion,jobs,url
gh run view 52675360985 --repo "$REPO" --json databaseId,headSha,status,conclusion,jobs,url
gh run view 52675360974 --repo "$REPO" --json databaseId,headSha,status,conclusion,jobs,url

# List/download artifacts for an exact run
gh run download 52675361040 --repo "$REPO" --dir evidence/native-core
```

Before rerunning, re-check the run's SHA and determine whether rerun-all or failed-jobs-only is appropriate. Use GitHub's rerun action on the existing run where possible. Do not dispatch a workflow with an ambiguous ref. If dispatch is unavoidable, pin the ref to the exact full SHA and record the new run ID separately from historical evidence.

## 5. Artifact integrity

For each downloaded artifact, record artifact ID, name, run ID, source SHA, upload time, expiration, and SHA-256. Example:

```bash
find evidence -type f -print0 | sort -z | xargs -0 sha256sum > evidence/SHA256SUMS
sha256sum -c evidence/SHA256SUMS
```

Keep original workflow artifacts unchanged. Store derived manifests separately. Verify signatures with the documented trusted public key and verifier; record key identifier, algorithm, verification result, and verifier version. A checksum proves byte identity, not correctness, authorization, or chain of custody.

## 6. Gate vocabulary and current evidence snapshot

Use only `PASS`, `FAIL`, `QUEUED`, `NOT RUN`, `GAP`, and `HOLD`. Keep execution state separate from evidence sufficiency.

| Gate | Snapshot | Release condition |
|---|---|---|
| Native Core tests | PASS | Signed-green-receipt job completes and receipt is verified |
| Native signed receipt | QUEUED | Receipt artifact exists, signature verifies, SHA matches |
| Cascade | QUEUED (20/20 jobs at prior inspection) | Every required wave completes and aggregate proof is retained |
| Freeze | IN PROGRESS; full suite and later steps not yet complete | Full suite, scans, runtime probe, signed receipt and attestations pass |
| Live inference | GAP | Configured runtime/model performs real measured inference with signed evidence |
| InferenceMesh licensing | GAP / HOLD | Required third-party rights and provider/model permissions are explicitly cleared |
| Safeguarding consensus evaluator | NOT RUN in this evidence snapshot | Exact-SHA syntax and unit tests pass; this is not production integration |

Previously collected scale proof described a logical in-process simulation, not distributed agents or model inference. Previously collected live-inference receipt reported zero inference and a GAP. Previously collected licensing report showed third-party rights pending and zero model/provider use allowed. These facts must not be re-labeled as production capability.

## 7. Release decision

Release remains **NOT APPROVED** until all required technical gates are complete, no required jobs are queued or failed, evidence is exact-SHA and integrity-checked, and independent security/privacy and legal reviewers sign off. Partner MOUs and incident-response authority are separate prerequisites. A deterministic consensus ACCEPT authorizes only its named internal platform transition and is not a pilot or dispatch approval. This runbook itself is not an approval.
