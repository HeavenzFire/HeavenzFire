# Embodied Council Run Contract

**Branch:** `feat/council-chamber-zachary-dakota-hulse`  
**Runtime:** local Node.js, classical-hardware emulation only.

## What this run proves

The embodied-run harness instantiates up to 768 bounded emulated seats from non-living seed archetypes. Each seat receives:
- Presence state bound to the Council Chamber.
- Supported sense modalities and a deterministic environment fixture observation.
- A virtual-only action surface with bounded movement; physical actuation remains disabled.
- In-process memory metadata and a content hash of its body state.
- A vote-provenance record bound to the archetype, persona provenance, body-state hash, and perspective.

Every seat executes one observation, one virtual movement, and one emulated perspective action. The run report retains one body record and one provenance record per seat, plus the Council Chamber ledger verification result.

Living-person archetypes are excluded from generated seat instances. They require separate explicit consent evidence. Unknown identities remain unknown; imagined identities remain labeled as constructed. No voice or likeness asset is generated.

## Consensus boundary

The 768 seat outputs are emulated perspectives, **not 768 independent reviewers**. They are not passed to the independent-review consensus engine as votes. The engine receives zero independent reviews and must return `ABSTAIN` with `INDEPENDENT_REVIEW_INSUFFICIENT`. Dissent is retained in the Council Chamber proposal and the run report. This is deliberate: role count, process count, and independent evidence are not interchangeable.

## Reproduction

```sh
node src/council-chamber/embodied-run.cjs --report council-embodied-run.json
node --test test/council-chamber.test.cjs test/council-chamber-embodied.test.cjs UnifiedField/AvatarBody/avatar-body.test.cjs tests/consensus.test.cjs
```

The report records measured wall time, mind/body/action/failure counts, position counts, dissent count, final decision, decision hash, ledger head, and one provenance record per perspective. A duration such as 0.44 seconds is not asserted in advance; it must be read from the produced report and independently reproduced on the target hardware.

## Explicit non-claims

This harness does not create consciousness, independent human opinions, physical senses, real-world movement, connected hardware, or a quantum speedup. Sensors are deterministic fixture inputs; movement changes only a bounded virtual pose. Memory is in-process and is not persistent. The run makes no network calls and emits no telemetry.
