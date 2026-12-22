# Unified Field component registry

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Purpose

This is the repository-resident, machine-checkable wiring map for the 30 components reported in the local Unified Field inventory. It reuses the existing Swarm16 and SophiaUnified work as evidence where paths were inspected; it does not duplicate either implementation.

The registry records component ID, layer, owner seat, interface summary, distinct verifier seat, dependency edges, and conservative evidence status. Its repository baseline was refreshed to main `0a1ee63d6ff8b576988f47e8810d02dcd4084f06` on 2026-12-21; this metadata refresh does not promote any component to a live-runtime claim. `integration` explicitly depends on the components it binds. The validator rejects unknown dependencies, duplicate IDs, self-verification, orphan nodes, missing sinks, unexpected cycles, and dishonest evidence-status combinations.

## What it proves — and does not prove

**It proves:** the JSON parses; the declared 30 IDs are unique; each owner/verifier is a known distinct seat; dependency references resolve; the graph has no orphan/no-sink condition; the only accepted cycle is the explicitly retained `adversary <-> consensus` warning; measured-in-repo records point to repository-relative evidence paths; the report and SHA-256 digest are deterministic for the same JSON.

**It does not prove:** any component is running, reachable, deployed, connected to another at runtime, correctly configured on Zach's machine, or safe in production. It does not probe local services, models, cameras, microphones, browser state, network paths, or cloud seats. A path is evidence that an artifact exists in this repository, not evidence of a live service. No seat identity is cryptographically authenticated by this registry.

## Status definitions

- `measured-in-repo`: a relevant artifact was fetched and inspected in the named repository path. It is not a live probe.
- `briefed-not-collected`: component is in the supplied inventory and has an interface/dependency record, but component-specific repository evidence has not been collected here.
- `local-only-unprobed`: reported as a local-side component; no local runtime, endpoint, or device was probed.
- `awaiting-input`: insufficient definition to responsibly specify a component interface or evidence boundary.

Current counts from `components.json`:

| Status | Count |
|---|---:|
| measured-in-repo | 5 |
| briefed-not-collected | 22 |
| local-only-unprobed | 3 |
| awaiting-input | 0 |
| **Total** | **30** |

Measured repository evidence is limited to existing Swarm16/Sophia artifacts and the existing Unified Field online boundary documentation. The record-integrity entry points to the Swarm16 hash-chain implementation; this remains code-level evidence, not an external anchor or live integrity probe. It does not upgrade the separate Muse local registry's 30-component wiring PASS into a repository or live-runtime claim.

## Layers

- **ground** — evidence, policy, storage, integrity, foundational records.
- **spine** — routing, verification, consensus, bridges, control.
- **body** — room, avatar, physical state, voice/HUD composition.
- **hands** — input/output and operator-facing adapters.
- **assembly** — integration, orchestration, deployment, and composed work.

## Known warning — do not hide

`adversary` and `consensus` depend on each other. This is a circular verification relationship and remains the one validator warning, not a pass condition and not silently rewritten.

The designed fix is the Frankenstein three-seat rule: every reviewed task assigns three distinct seats — owner/author, independent verifier, and adversarial reviewer. A third distinct attestor can break the circular trust dependency for a decision. This is a **designed policy**, not a completed repair of the component graph and not evidence that those seats are live. The dependency cycle remains visible until an independently reviewed architecture change is implemented and measured.

## Burn-down order for briefed-not-collected

1. **Evidence and trust foundations:** `security`, `control-plane`, `persistence`, `record-integrity`, `cookieless`. Fetch exact source paths, tests, ownership, and threat boundaries first.
2. **Governance and integration:** `consensus`, `adversary`, `bridge`, `github-poller`, `integration`. Preserve the mutual-pair warning; independently attest before proposing a repair.
3. **Core execution:** `physics`, `thousand-agent-orchestrator`, `cumulative-work`, `deployment`. Distinguish logical plans from executed workers.
4. **Embodied surfaces:** `room`, `form`, `avatar`, `voice`, `hud`, `sophia-room`. Verify consent, identity, and device boundaries separately.
5. **Long-horizon and lab lanes:** `thousand-year`, `time-dilation`, `lab-q1-robustness`. Require concrete contracts and reproducible tests before status promotion.

Local-only unprobed components (`local-ai`, `memory-bridge`, `webcam`) require a separately authorized local measurement session. Do not substitute repository evidence or a wiring diagram for local probes.

## Run validation

From repository root:

```sh
node --test UnifiedField/registry/registry.test.mjs
```

The tests use Node's built-in runner and Web Crypto; no package install is required. The same validator is an ES module and can be imported by a browser page. The static page loads only sibling files; no CDN, external script, font, image, telemetry, or API is used.

## Deterministic report and digest

`validateRegistry(registry)` returns stable errors, warnings, counts, sink IDs, and orphan IDs. `deterministicReport(registry)` adds sorted status/layer counts. `hashRegistry(registry)` computes SHA-256 over canonical key-sorted JSON; `buildRegistryReport(registry)` returns both report and digest. The digest is a reproducibility fingerprint, not a signature, trusted timestamp, or external anchor.


## Integration reconciliation (2026-12-22)

This integration branch carries the canonical registry snapshot from `8bbaa284d2dd08827f0df210e940eb7e87204fdf` and the Christmas proof artifacts from `acfeb6b5e59c0eec038704b8c4de0138800f4fe4`. The two references are divergent from current main; their shared merge base is `599e8db4dacc621324edffc2cf7ed2088c014037`. The registry's 30 component IDs and their established order are retained. Christmas proof material remains separately identified and is not reclassified as registry entries. See `reconciliation.json` and `registry.schema.json`.
