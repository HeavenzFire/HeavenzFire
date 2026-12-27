# Swarm16 — static deterministic orchestrator

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

**Live deployment (2026-12-23):** GitHub Pages is deployed via GitHub Actions. The live site is based on `main` at `f9e9005886bfe5faf05d042c0922d7c735cc60da`. The 12/12, 28/28, and 8/8 counts remain prior reported results; they were not rerun as part of this hosting update.

## Christmas proof page
The [Unified Field Christmas proof page](./proof.html) is a static, evidence-bounded introduction. It distinguishes measured repository test results from architectural intent and explicit abstains. It does not connect the local core, deploy a client system, or claim real-world impact. The static proof page is hosted live; that hosting is not evidence of an operational client system.

Run the local content guard and read-only verifier with:

```sh
node --test UnifiedField/AgentHive/online/proof.test.mjs
node UnifiedField/AgentHive/online/proof-verify.mjs
```

The [ranked next-slices queue](./NEXT-SLICES.md) identifies the next evidence gates without implying they are complete.

## What this is
A browser-and-Node deterministic state machine for the repository's existing 16 logical roles. It reuses the canonical role IDs, titles, task descriptions, and dependency DAG from `UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs`.

It records run creation, human approval, ternary admission, dispatch decisions, outcomes, attestation fields, bounded retries, budgets, and a SHA-256 hash-chained ledger. The same seed and inputs reproduce the same initial run ID and ledger hash.

## What this is not
- Not 16 live LLM workers, model instances, agents, or autonomous processes.
- Not an inference backend, task executor, hosted service, or connection to the local Unified Field.
- Not a cryptographic identity or signature system for human approvals or attestations.
- Not proof that a role result is true. Accepted state requires a distinct attestor field and +1 verified decision; the page does not authenticate that attestor.
- Not integrated into the local 30-component registry or existing PeerLink cloud runner.

A dispatch entry means only that the state machine recorded an approved, admitted role slot. It does not mean a worker ran.

## Run locally
Requires Node.js with Web Crypto and the built-in test runner; no package installation is required.

```sh
node --test UnifiedField/AgentHive/online/swarm16.test.mjs
```

Serve the repository directory with a static file server that does not inject scripts or analytics, then open `UnifiedField/AgentHive/online/index.html`. The page imports only sibling `swarm16.mjs`. Direct file opening depends on browser support for ES modules and Web Crypto; if module loading is restricted for file URLs, use a local static file server.

## Online/static hosting
The directory is statically hosted by GitHub Pages via GitHub Actions (deployed 2026-12-23 from main baseline `f9e9005886bfe5faf05d042c0922d7c735cc60da`). Hosting does not add a backend or connect the local core. Do not add a CDN, analytics, remote font, external asset, or runtime service.

## Trust model and hybrid boundary
- Static client-side artifact; zero backend, telemetry, analytics, CDN, and external network calls.
- No calls to the operator's local core, model server, PeerLink, or inbound service on the operator's machine.
- The self-hosted side remains separate; its zero-telemetry and default-deny egress posture are not changed or proven here.
- Human approval is required before dispatch records can be created.
- Ternary admission: +1 ALLOW; 0 ABSTAIN/quarantine; -1 DENY.
- Unverified output remains `review_required` and cannot satisfy dependent roles.
- Concurrency, retries, and total dispatch count are bounded.
- The hash chain includes a digest binding the exported state snapshot to its final ledger entry, so ordinary edits to state fields are rejected on import. The ledger is still not a signature, trusted timestamp, or truth oracle; an editor able to recompute the entire chain can forge it.

## UI workflow
1. Create a run with a goal and seed.
2. Enter a human approval ID and explicitly approve.
3. Set per-role admission; default is 0 ABSTAIN. Only +1 creates a dispatch record.
4. Record an outcome. Failures can retry within attempt and total-budget limits.
5. A successful result without a distinct +1 attestor remains `review_required`.
6. Export state as JSON or import JSON whose ledger verifies.

## Verification
The Node suite is committed as `swarm16.test.mjs` and defines 12 tests. `node --test` was not executed in the builder container: Node v22.16.0 was available, but fetching the branch files into that container failed because DNS could not resolve `raw.githubusercontent.com` (`curl` exit 6). A separate V8 harness executed 10 equivalent functional assertion groups against the fetched branch module with a SHA-256 compatibility shim; this is not a Node test-runner result and does not replace the 12 tests. That verification note describes the earlier pre-deployment audit, not the current live-hosting state. The 12/12, 28/28, and 8/8 figures remain historical records and are not represented as reruns by this documentation update.

## Provenance
Role definitions reuse the in-repository canonical role source. The browser state machine is separate and does not import or modify the existing CommonJS orchestrator.
