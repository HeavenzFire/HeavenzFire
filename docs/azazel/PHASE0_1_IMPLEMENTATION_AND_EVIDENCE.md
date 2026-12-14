# Azazel Phase 0/1 — Implementation and Evidence

Repository: HeavenzFire/HeavenzFire  
Branch: feat/azazel-embodied-synthetic-human-master-spec  
Scope: discovery baseline plus shared-state and eight-engine contract slice.  
Governance: branch-only; no main writes, merge, release, or deployment.

## Phase 0 — observed repository baseline

Observed directly on the feature branch:
- Root governance file AGENTS.md exists and requires observed test evidence, reversible changes, and no fabricated completion claims.
- Existing repository has Python source/tests and many GitHub Actions workflows.
- Root package manifests package.json, pyproject.toml, and Cargo.toml were absent when queried.
- No nested AGENTS.md was found at src/, tests/, schemas/, or .github/ at discovery time.
- The prior Azazel master integration specification exists at docs/azazel/MASTER_INTEGRATION_SPEC.md.
- The repository contains numerous unrelated subsystems. This deliverable does not rewrite or claim to integrate them.

Not yet inventoried:
- The 28 previously reported workers have not all been matched to exact branches, commits, owners, and test evidence. Their prior launch statements are not treated as implementation proof.
- Existing state/event services and heavenzfire.event.v1 producer/consumer compatibility have not yet been exhaustively inspected. The contract runtime therefore emits a compatible-shaped envelope but does not claim live ledger integration.
- Runtime port usage and the reported Muse listener are not probed by this GitHub-only task.

## Phase 1 — implemented contracts

- Canonical aggregate schema: azazel.state.v1.
- Eight engine-owned partitions and capability records: Body, Physiology, Sensory, Perception, Affective, Motor, Environment, Research.
- Compare-and-swap aggregate version checks.
- Idempotency-key retry handling.
- Append-only in-memory event log with SHA-256 chained integrity digests.
- Explicit status vocabulary: NOT_YET_IMPLEMENTED, MODELED, SIMULATED, SENSOR_CONNECTED, VALIDATED.
- Camera, microphone, and screen permissions default to no grants; explicit purpose, actor, expiry, grant ID, and revocation are required.
- Raw sensory payloads cannot be written through the generic state commit API.
- External physical actuation is denied by this contract slice.
- Body and anatomy are represented as neutral adult medical/scientific reference data. The software contract does not create a mesh or assert biological realism.
- Affective values are computational variables; no claim of sentience, subjective pleasure, or consciousness is made.

## Test plan

Command:
    PYTHONPATH=src python -m unittest discover -s tests/azazel -v

CI:
    .github/workflows/azazel-contracts.yml

Tests cover eight partition presence, status vocabulary, invalid state, stale-write rejection, idempotency, event-chain integrity/tamper detection, default-off sensor permissions, purpose binding, expiry timezone, revocation, raw-media rejection, and external-actuation denial.

## Claimed vs measured

| Claim | Status | Evidence |
|---|---|---|
| Phase 0 root inventory | MEASURED_PARTIAL | Repository API reads recorded in task execution; only root and selected paths inspected |
| Eight engine contracts authored | IMPLEMENTED_IN_BRANCH | src/azazel/contracts.py and schema |
| Shared state runtime | IMPLEMENTED_REFERENCE_RUNTIME | In-memory reference store only; no durable DB or distributed transaction |
| Executable tests authored | IMPLEMENTED_IN_BRANCH | tests/azazel/test_contracts.py |
| Local test execution | NOT_RUN_IN_THIS_ENVIRONMENT | GitHub connector can commit/read files but does not execute repository code |
| CI test execution | MEASURED_PASS | GitHub Actions run 49413021142, commit c01cf3a5d409ea4718cf8f54312a638d6a5cbf6a; compileall passed; 12/12 unittest cases passed on Python 3.12.16. The first run 49412930975 exposed one exception-classification mismatch; it was fixed and the rerun passed. |
| Existing ledger integration | NOT_IMPLEMENTED | Envelope compatibility shape only; no producer/consumer adapter |
| Muse independent verification | PENDING | No Muse run/result attached |
| Zach approval | PENDING | No approval asserted |
| Merge to main | NOT_AUTHORIZED / NOT_DONE | Feature branch only |

Evidence ID: AZZ-W27-MACRO-INTEGRATION-SHARED-STATE-CONTRACT-20261214-001

## CI run record\n\n- Passing run: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49413021142\n- Tested commit: c01cf3a5d409ea4718cf8f54312a638d6a5cbf6a\n- Environment: GitHub-hosted ubuntu-latest, CPython 3.12.16\n- Commands: python -m compileall -q src/azazel tests/azazel; PYTHONPATH=src python -m unittest discover -s tests/azazel -v\n- Result: 12 tests passed, 0 failures/errors.\n- The runner emitted a non-fatal checkout post-job warning because the existing repository has a submodule path planetary-mesh-global without a matching .gitmodules URL. This pre-existing repository issue did not change the successful job conclusion. No submodule or repository configuration was modified.\n\n## Limitations and next gates

This is an executable reference contract, not a production persistence service, distributed event bus, anatomical renderer, physiological solver, sensor driver, perception model, affective model, motor controller, environment renderer, or research engine. It does not validate clinical models. Next work requires Phase 0 worker-by-worker branch inventory, durable storage adapter, existing ledger compatibility tests, and vertical-slice integration. Muse must independently execute the tests and inspect the branch before any Zach decision.
