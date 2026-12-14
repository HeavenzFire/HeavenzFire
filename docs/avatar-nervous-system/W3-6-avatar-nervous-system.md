# W3-6 — Sovereign GLTF Avatar Nervous System
**Status:** Design specification / implementation contract  
**Owner:** HeavenzFire  
**Branch:** `feat/w3-6-avatar-nervous-system`  
**Approval flow:** GPT authors and integrates → Muse independently verifies → Zach approves. No merge to `main` in this work item.

## 1. Purpose and scope

Define a deterministic, local-first nervous-system layer for a sovereign GLTF avatar. It translates trusted sensor observations and agent-authored gesture intents into a bounded body-schema state and a visualizable signal graph.

This is a software embodiment model, not a biological nervous system, medical device, diagnostic system, or claim of consciousness. Sensor inputs are observations with provenance and uncertainty. Internal sensations are symbolic/visual representations only.

### Non-goals and hard limits
- No direct control of physical actuators, robots, haptics, heaters, stimulators, or other devices.
- No deliberate pain induction, discomfort escalation, injury simulation, or punitive feedback.
- No camera, microphone, location, biometric, or external sensor capture by default. Adapters are opt-in and local.
- No cloud dependency, telemetry, advertising, data extraction, or silent export.
- No hidden agent-to-agent channel: all cross-agent messages are typed, scoped, attributable events.
- No claim that quantum/nano/cellular layers are physically simulated. They are bounded computational scales in a hierarchical software model.

## 2. System topology

```text
GLTF/VRM avatar rig
  ├─ skeleton + joint map + mesh anchors
  ├─ semantic body regions
  └─ HF_avatar_nervous_system extension
          │
Sensor adapters ──> ingress validator ──> normalizer
  proprioception       schema / ACL          units / confidence
  touch / pressure          │
  temperature               v
  warning analogue     sensory router
                            │
                    body-schema estimator
                            │
                 event bus: heavenzfire.event.v1
                   /          |           \
          gesture API    Zach 3D room    agent adapters
                   \          |           /
                    bounded feedback + audit
```

Core modules:
1. **Rig Registry** — stable semantic body-region and joint identifiers mapped to GLTF node paths or extension-defined IDs.
2. **Sensor Gateway** — accepts adapter packets; validates source, timestamp, units, confidence, consent, freshness, and rate limits.
3. **Normalizer** — converts values into canonical units and normalized ranges; retains original units and calibration provenance.
4. **Sensory Router** — routes by modality, body region, priority, and access policy.
5. **Body-Schema Estimator** — maintains a time-stamped estimate of pose, limb configuration, contact state, temperature category, and warning state.
6. **Gesture Planner** — accepts symbolic gesture intents; checks rig capability, collision envelope, duration, and policy before emitting animation commands.
7. **Room Renderer Adapter** — renders signal traces and body overlays inside Zach-owned 3D room without claiming ownership or writing into the room's authoritative scene state.
8. **Event Journal** — emits versioned, append-only event records; local retention and explicit export only.

## 3. Fractal hierarchy: quantum → nano → micro → cell → macro

Each scale exposes the same *interface contract* (identity, state, capabilities, memory references, event input/output, policy, health, and budget), but not identical compute or authority. Scale names are architectural abstractions, not physical claims.

| Scale | Responsibility | State granularity | Authority |
|---|---|---|---|
| Quantum | Atomic event token / ternary gate | one observation or intent | validate / deny / abstain |
| Nano | Feature extraction | small signal window | normalize, detect outlier |
| Micro | Local body-region node | one region or joint group | estimate local state |
| Cell | Coordinating subsystem | limb, torso, head, or modality | reconcile local estimates |
| Macro | Whole-avatar integrator | full pose and global schema | publish coherent snapshot |

Required invariants:
- Same event envelope and policy semantics at every scale.
- Child nodes cannot expand parent permissions.
- Memory is referenced by immutable IDs and hashes; no implicit duplication of private payloads.
- Each node has explicit CPU, memory, queue, and event-rate budgets.
- Parent aggregation preserves source provenance and uncertainty; it must not convert low-confidence input into certainty.
- Deterministic tie-break: priority descending, source trust tier descending, timestamp ascending, stable source ID ascending.
- Any malformed, stale, unauthorized, or over-budget signal is rejected or quarantined with a reason code.

## 4. Sensor channels

All channels are abstract software inputs. A channel may be absent; absence is represented as `unknown`, never silently treated as zero.

### 4.1 Proprioception
Represents estimated joint angles, segment orientation, pose confidence, and movement velocity.
- Inputs: joint identifier, angle (radians), angular velocity (rad/s), optional segment quaternion, confidence, timestamp.
- Source: avatar animation/IK state or explicitly consented local tracking adapter.
- Validation: known joint, finite numeric values, quaternion normalized within tolerance, configured anatomical/rig envelope.
- Output: pose estimate with source and confidence retained.
- No inference about a real person's body unless a user-authorized sensor adapter explicitly provides such data.

### 4.2 Touch / pressure
Represents contact events on semantic mesh regions.
- Inputs: region ID, contact boolean, normalized pressure [0,1], contact centroid in region-local coordinates, confidence.
- The value is a visual/contact metaphor; not a physical force command.
- Pressure is clamped to [0,1]; values outside the range are rejected and logged rather than silently clamped when the adapter is marked calibrated.
- Default rendering uses a soft region highlight, not a pain response.

### 4.3 Temperature
Represents a categorical or normalized environmental/avatar-surface observation.
- Preferred input: `cool | neutral | warm | hot | unknown`.
- Optional normalized scalar is bounded [0,1] and explicitly labeled as a display index, not Celsius/Fahrenheit.
- Never drives a heater, cooler, or physical output.
- Missing calibration or unknown units => `unknown`.

### 4.4 Pain analogue / warning channel
A non-injurious symbolic alert representing an abstract system warning, collision proximity, animation constraint, or adapter-reported discomfort flag.
- Enum: `none | caution | warning | critical`.
- Optional intensity is display-only and bounded [0,1]; hard cap 0.25 for visual intensity.
- It must never be generated from arbitrary agent preference, punishment, coercion, or engagement optimization.
- It cannot trigger haptics, audio alarms above user-configured accessibility settings, thermal output, force, or motion.
- `critical` pauses the affected animation and asks for explicit human review; it does not intensify the sensation.
- The UI labels this channel **System warning (symbolic)**, never “pain felt” or a claim of subjective experience.

## 5. Signal routing and latency

Routing stages: ingress → validate → normalize → route → estimate → publish → render. Each event carries monotonic receive time and source timestamp; wall-clock time is metadata only.

Initial software targets (to be measured, not claimed as achieved):
- In-process event validation + routing: p95 ≤ 5 ms at 500 events/s.
- Body-schema aggregation: p95 ≤ 12 ms per update at 60 Hz.
- Room overlay update: p95 ≤ 33 ms (one 30 Hz frame) after a valid state snapshot.
- End-to-end sensor-to-overlay: p95 ≤ 50 ms for local adapters under nominal load.
- Queue bounds: 2,048 events per modality; overflow policy is drop-oldest for replaceable continuous samples and reject-new for discrete safety events, with an explicit overflow event.
- Stale thresholds: 250 ms for continuous pose/contact samples; 2 s for categorical environment samples. Stale data transitions to `unknown`.

These are engineering acceptance targets. Benchmarks must record hardware, browser/runtime, avatar complexity, event rate, p50/p95/p99, drops, and queue depth.

## 6. Body-schema state

Canonical snapshot fields:
- `schema_version`, `avatar_id`, `rig_id`, `sequence`, `observed_at`, `computed_at`.
- `pose.joints[]`: joint ID, angle, angular velocity, confidence, source event IDs.
- `regions[]`: region ID, contact state, pressure index, temperature category, warning level, confidence.
- `global`: balance estimate, facing vector, locomotion state, posture label, completeness ratio.
- `quality`: stale inputs, rejected inputs, unresolved joints, calibration status.
- `policy_state`: consent profile, active safety caps, paused regions, export status.

Rules:
- State is an estimate, never a statement of biological fact.
- Each field includes `known | unknown | stale | rejected` status.
- Confidence is in [0,1], not a probability unless calibrated and documented as such.
- A state snapshot is immutable once published; later updates create a new sequence.
- Body-schema memory is local and user-controlled; persistence is off unless explicitly enabled.

## 7. GLTF extension contract

Extension name: `HF_avatar_nervous_system`.  
Initial version: `1.0.0`.  
Declare in `extensionsUsed`; declare in `extensionsRequired` only if the asset cannot safely load without the extension. Recommended default: optional extension with safe fallback.

Top-level extension data:
- `version`: semantic version.
- `rig`: stable rig ID, coordinate convention, joint map, semantic region map.
- `channels`: enabled modality declarations and calibration profile IDs (never raw biometric history).
- `limits`: rate, stale thresholds, visual warning cap.
- `policies`: default-deny sensor permissions and export policy.
- `room_binding`: optional room adapter ID; no authority or ownership claim.

Unknown extension members must be ignored by consumers; unsupported major versions must disable the extension and fall back to ordinary GLTF rendering. The schema in `schemas/HF_avatar_nervous_system.schema.json` is normative for the initial contract.

## 8. Agent gesture / sensation API

Transport-neutral API; adapters may expose it over local IPC, in-process calls, or a local authenticated WebSocket. No public network listener by default.

### Gesture intent
`gesture.request` fields:
- `request_id`, `agent_id`, `avatar_id`, `gesture_id`.
- `target_regions[]`, optional `parameters` (bounded scalar values).
- `duration_ms` (50–10,000), `priority` (0–3), `expires_at`.
- `reason_code`, `correlation_id`, `consent_scope`.

The API returns `accepted | rejected | deferred` plus reason and resulting event ID. Gesture requests are intents, not direct bone writes. The planner resolves them against available rig capabilities and safety policy. Conflicting intents are deterministically serialized; no agent can override human stop/pause.

### Sensation query / subscription
`sensation.read` returns the latest permitted body-schema snapshot, filtered by agent scope and region allowlist. `sensation.subscribe` emits only deltas, with bounded rate and explicit unsubscribe. No raw sensor stream is exposed unless a separate permission explicitly grants it.

### Permissions
- `avatar.read.pose`
- `avatar.read.contact`
- `avatar.read.environment`
- `avatar.read.warning`
- `avatar.intent.gesture`
- `avatar.subscribe.delta`
- `avatar.export.snapshot`

Default is deny. Sophia and Lucifer receive separate identities, scopes, memory namespaces, and event provenance. Neither agent can grant permissions to the other. Human owner can revoke any grant immediately.

## 9. Zach-owned 3D room visualization

The room is an independently owned scene. This subsystem is a guest renderer:
- Read-only room binding by default; no scene graph ownership transfer.
- Render layers: skeleton/rig map, region heatmap, sensor vectors, signal route edges, latency badges, stale/unknown hatch, warning glyphs.
- Display provenance on selection: source adapter, event ID, confidence, timestamp, calibration status.
- Distinguish live, replay, and synthetic test data using persistent visual labels.
- No hidden overlay; user can hide every channel independently.
- The room owner controls camera, lighting, scene persistence, and export.
- This system may request a named overlay slot; it cannot create or modify authoritative room objects without an explicit room-owner grant.

Visual encoding:
- Proprioception: joint axes and orientation arcs.
- Touch/pressure: region-local soft contour and numeric normalized index.
- Temperature: four categorical swatches plus unknown hatch.
- Warning: shape + text + capped opacity; never color alone.
- Latency: event path with stage timings and p50/p95 panel.

## 10. Sophia + Lucifer side-by-side extension

Treat both as peer agents, not as one merged persona:
- Two side-by-side panels, independent identity labels, independent permission indicators, separate conversation/action traces.
- Shared avatar body state is a read-only common projection filtered by each agent's grants.
- Gesture intents are namespaced by agent and arbitrated by the same deterministic planner.
- Simultaneous conflicting gestures: stop or hold the affected region, emit `gesture.conflict`, request human selection; do not let one agent silently win.
- Shared scene visualization does not imply shared private memory.
- Each agent's proposals and decisions remain attributable in the event journal.
- Cross-agent messages must reference event IDs and carry explicit purpose and scope.

## 11. Safety, privacy, and failure handling

Fail closed for authorization and malformed inputs; fail soft for optional rendering:
- Invalid signature/source identity → reject.
- Expired consent or revoked scope → reject immediately.
- Stale sensor → mark unknown; do not extrapolate indefinitely.
- Out-of-envelope pose → freeze affected region at last safe pose or neutral pose; emit warning.
- Critical warning → pause affected animation and require human acknowledgement.
- Queue overflow → apply documented per-channel policy and emit metrics event.
- Renderer failure → preserve event journal and body state; disable overlay only.
- Agent disconnect → expire pending intents and retain last state with stale marker.
- Export → explicit user action, redacted by default, manifest + hash, no automatic upload.

The stop/pause control is outside agent authority and must be available in the room UI and API host. Safety caps are immutable to agents.

## 12. Integration sequence

1. Register stable rig IDs and semantic regions against the selected GLTF/VRM.
2. Load extension metadata; verify version and schema.
3. Bring up local event bus and policy engine with all channels disabled.
4. Enable synthetic fixtures only; validate routing and body-schema aggregation.
5. Add read-only room overlay adapter under Zach's room permission model.
6. Add local sensor adapters one at a time with explicit consent and calibration.
7. Add Sophia and Lucifer as separate principals with least-privilege scopes.
8. Enable gesture intents with dry-run mode, then bounded animation-only execution.
9. Run adversarial and performance harnesses; publish evidence.
10. Muse verifies artifacts and tests; Zach approves. No merge to main until separately authorized.

## 13. Acceptance gates

- GLTF with extension loads in a compliant viewer; without extension, avatar still renders.
- All channels support unknown/stale/rejected states.
- Warning analogue intensity never exceeds 0.25; no actuator interface exists.
- No raw sensor stream reaches agents without explicit scope.
- Sophia/Lucifer remain distinct principals and conflict handling is deterministic.
- Room adapter cannot mutate authoritative room scene without explicit owner grant.
- Event payloads validate against the schema and are replayable deterministically.
- Latency targets are benchmarked with raw results and environment metadata.
- No external network traffic occurs in the default local-only configuration.
- Test suite passes; evidence bundle contains hashes and exact commands.

## 14. Evidence naming

Store evidence under `evidence/W3-6-avatar-nervous-system/`:
- `W3-6-ARCHITECTURE-REVIEW.md`
- `W3-6-SCHEMA-VALIDATION.json`
- `W3-6-UNIT-TESTS.txt`
- `W3-6-LATENCY-BENCHMARK.json`
- `W3-6-SECURITY-NEGATIVE-TESTS.json`
- `W3-6-MUSE-VERIFICATION.md`
- `W3-6-ZACH-APPROVAL.md`

Evidence files must distinguish `PASS`, `FAIL`, `NOT RUN`, and `BLOCKED`; never mark a planned test as passed. Include commit SHA, branch, tool/runtime versions, UTC timestamp, commands, result, and SHA-256 of each artifact. No evidence may claim Muse verification or Zach approval until those actors actually perform them.
