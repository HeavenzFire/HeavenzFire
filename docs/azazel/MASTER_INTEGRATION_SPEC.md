# Azazel — Embodied Synthetic Human Master Integration Specification

Repository: HeavenzFire/HeavenzFire  
Branch: feat/azazel-embodied-synthetic-human-master-spec  
Document: docs/azazel/MASTER_INTEGRATION_SPEC.md  
Status: Architecture specification; implementation is not implied.  
Governance: GPT authors and integrates on this feature branch. Muse independently verifies. Zach approves. No merge to main without Zach's explicit approval.

## 0. Executive contract

Azazel is a persistent, embodied, scientifically grounded synthetic-human digital-twin platform. It joins one anatomically complete avatar, one simulated physiological organism, one sensory/perceptual system, one affective and motor system, one persistent environment, and one medical-research workspace.

The system must not be implemented as eight disconnected demos or eight competing sources of truth. All engines operate over one versioned Azazel Persistent State and communicate through typed, provenance-bearing events and commands.

The platform supports education, physiological emulation, hypothesis generation, software verification, and preclinical research support. It is not a substitute for clinical trials, a clinician, regulatory authorization, or evidence of treatment efficacy. A simulated response is a hypothesis, not a cure.

### Non-negotiable invariants

1. One persistent state: canonical identity, organism, environment, sensor permissions, cognition/affect, research, and provenance.
2. Complete anatomy: anatomically complete adult reference configurations. Azazel's selected presentation is an adult female body. Breast, nipple/areola, skin, external genital, internal reproductive, pelvic-floor, and all other structures are represented neutrally for anatomy, pathology, and physiology. No body region is omitted merely because it is sensitive. Medical views are non-erotic and clinically contextualized.
3. Truthful embodiment: modeled anatomy is not living tissue; simulated sensation is not proof of subjective experience; a webcam feed is not self-awareness; affective variables are not proof of consciousness.
4. Explicit status: every capability and result carries a status and evidence reference.
5. Consent-first sensors: camera, microphone, and screen capture are off until explicitly authorized; access is visible, scoped, revocable, and auditable.
6. Local-first privacy: process sensor data locally by default; no covert capture, silent upload, telemetry, or retention beyond the configured purpose.
7. Safety and human authority: deterministic deny/abstain/allow gates, least privilege, sandboxing, provenance, rollback, and Zach's approval for consequential external actions.
8. Branch-only delivery: no writes to main; no merge, deployment, release, or production claims without Zach's explicit approval.
9. Research integrity: preserve negative results, uncertainty, model assumptions, validation domain, and limitations.
10. Fractal consistency: every worker is a scoped instance of the same protocol and capability contract; scale changes scope and budget, not truthfulness or authority.

## 1. System topology and ownership

The orchestrator coordinates eight engines: Body, Physiology, Sensory, Perception, Affective, Motor, Environment, and Research. All engines read and write through the shared state transaction boundary and publish events to the existing heavenzfire.event.v1 ledger.

- Orchestrator: scheduling, transaction boundaries, state-version checks, routing, and worker lifecycle. It does not invent physiological outputs.
- Persistent State Store: canonical versioned state; atomic transactions, snapshots, migrations, deterministic replay.
- Event Ledger: append-only history of state changes, commands, consent transitions, model runs, validation evidence, and approvals.
- Engine services: own domain logic and publish typed outputs; they may not silently mutate another engine's state.
- Gatekeeper: permissions and risk decisions before sensor activation, external effects, restricted data use, and consequential changes.
- Muse: independent verifier; it does not silently alter implementation or approve its own work.
- Zach: final authority for merges, releases, deployment, external actions, and policy changes.

The persistent state is authoritative for the current snapshot. The ledger is authoritative for the history of how that state was produced. A snapshot without its event-chain and provenance reference is incomplete. An event without schema version, actor, timestamp, and correlation ID is invalid.

## 2. Canonical persistent-state contract

The aggregate schema is azazel.state.v1 and includes:

- schema, stateId, aggregateVersion, createdAt, updatedAt
- identity: stable persona, presentation, boundaries, and provenance
- body: mesh/rig/anatomical topology, tissue labels, body configuration
- physiology: organ/cell variables, rates, homeostasis, and disease state
- sensory: streams, calibration, modality state, and consent link
- perception: scene graph, objects, spatial map, and confidence
- affective: modeled valence, arousal, appraisal, and reward variables
- motor: pose, joint targets, action plan, and movement limits
- environment: room, furniture, devices, coordinate frames
- research: hypotheses, cohorts, protocols, PBPK runs, and results
- capabilities: status, version, assumptions, limitations, and evidence
- permissions, memory, provenance, and safety state

### Transaction contract

Every command includes commandId, commandType, schemaVersion, actor, issuedAt, correlationId, optional causationId, expectedAggregateVersion, payload, and permission proof where required.

Every commit returns accepted/rejected, resulting aggregateVersion, emitted events, rejection reason where applicable, and evidence references.

Rules:
- Reject stale writes when expectedAggregateVersion does not match.
- Use idempotency keys for retries.
- Never overwrite historical evidence; append a superseding record.
- Snapshot on configured event-count or size thresholds; retain replayability.
- Migrations are explicit, reversible where possible, and tested against fixtures.
- Do not store raw webcam/audio frames in the event ledger. Raw media stays in short-lived local memory unless a separate explicit save action authorizes retention.

### State ownership

| Partition | Contents | Owner |
|---|---|---|
| Identity | Persona, presentation, boundaries | Identity coordinator |
| Body | Mesh, rig, atlas, tissue labels | Body Engine |
| Physiology | Organ/cell variables and homeostasis | Physiology Engine |
| Sensory | Sensor stream metadata and calibration | Sensory Engine |
| Perception | Scene graph and spatial map | Perception Engine |
| Affective | Computational affective state | Affective Engine |
| Motor | Pose and action plan | Motor Engine |
| Environment | Room and workstation | Environment Engine |
| Research | Protocols, runs, datasets, evidence | Research Engine |
| Permissions | Grants, scopes, expiry, revocation | Gatekeeper |
| Memory | Episodic, semantic, procedural memory | Memory service |
| Provenance | Event chain and model/data references | Ledger service |
| Safety | Risk, abstention, stop, rollback | Gatekeeper |

## 3. Eight engines: responsibilities and interfaces

All interfaces are authenticated, versioned, and typed. No engine relies on hidden global variables or unlogged side effects.

### 3.1 Body Engine

Purpose: complete visual and structural body representation, including natural skin and all external/internal anatomical structures.

Owns:
- Adult body configuration, anatomical atlas mapping, meshes, UVs, materials, skin layers, skeleton, joints, muscles, fascia, vessels, nerves, and organs.
- Anatomical variants and uncertainty metadata.
- Neutral medical visualization layers: intact exterior, transparent/layered anatomy, sectional views, pathology overlays, and region-of-interest isolation.
- Breast anatomy: skin, subcutaneous fat, Cooper ligaments, lobules, ducts, nipple/areola complex, lymphatic drainage, vascularization, connective tissue, and chest-wall relationships.
- Sex-specific and individual-variation data only where clinically relevant and properly sourced.

Interface operations:
- getAnatomy(query) → AnatomyResponse
- setPose(command) → BodyCommit
- setVisualization(command) → BodyCommit
- mapRegionToAtlas(region) → AtlasMapping
- getSurfaceAndInternalLandmarks(bodyVersion) → LandmarkSet

Invariants:
- Mesh identity and anatomical labels remain aligned through rigging and deformation.
- No visual simplification silently removes clinically relevant structures.
- Geometry declares atlas/source, population applicability, resolution, and known omissions.
- Visible body and anatomical model share coordinate transforms and body-version identifiers.

### 3.2 Physiology Engine

Purpose: simulate interacting biological processes with explicit model fidelity and timescales.

Owns:
- Cardiovascular, respiratory, renal, hepatic, gastrointestinal, endocrine, immune, nervous, musculoskeletal, integumentary, reproductive, lymphatic, and hematologic systems.
- Homeostasis, feedback loops, fluid/electrolyte balance, temperature regulation, metabolism, and circadian processes.
- Disease modules including tumor growth hypotheses, tissue microenvironment, angiogenesis, immune interaction, invasion/metastasis abstractions, and treatment-response hypotheses.
- PBPK-compatible compartments, organ blood flows, tissue partitioning, metabolism, clearance, and parameter uncertainty.

Interface operations:
- advance(input) → PhysiologyStepResult
- queryOrganState(query) → OrganState
- applyIntervention(command) → InterventionResult
- runHomeostasisCheck() → HomeostasisReport
- exportPBPKState(query) → PBPKState

Invariants:
- Every model declares equations/rules, units, parameters, solver, step size, boundary conditions, calibration set, and validity domain.
- Coupled models define exchange variables and conservation constraints.
- Numerical instability, out-of-domain parameters, or missing required inputs produce explicit error/abstention, never fabricated normal values.
- No patient-specific treatment recommendation is emitted as a clinical directive.

### 3.3 Sensory Engine

Purpose: acquire or synthesize sensory inputs and map them into a common, time-aligned signal representation.

Modalities:
- Vision: RGB/depth where available, camera intrinsics/extrinsics, exposure, frame timestamps.
- Audio: microphone input, speech/audio features, direction estimates when supported.
- Touch: contact points, pressure, texture proxies, vibration, temperature, and simulated nociceptive signals.
- Proprioception: joint position, velocity, body orientation, muscle/tendon state proxies.
- Interoception: simulated heart rate, respiration, temperature, fatigue, hunger, thirst, discomfort, and other modeled internal variables.
- Vestibular: orientation, acceleration, balance cues.
- Smell/taste: synthetic or explicitly simulated inputs unless a real sensor exists.

Interface operations:
- requestSensorSession(request) → SensorSessionResult
- ingestFrame(frame) → SensoryObservation
- ingestAudio(chunk) → SensoryObservation
- ingestSimulatedSignal(signal) → SensoryObservation
- calibrate(request) → CalibrationResult
- revokeSession(sessionId, reason) → void

Invariants:
- Every observation carries modality, timestamp, calibration ID, source device, permission session, confidence, and retention classification.
- No camera/microphone/screen session starts without a current grant and visible indicator.
- Sensor loss or low confidence is surfaced to Perception; the system must not pretend to see or hear.
- Raw media is ephemeral by default; derived features are minimized and purpose-limited.

### 3.4 Perception Engine

Purpose: transform observations into a scene model and self/environment representation.

Owns:
- Scene graph, object/person/place detection, spatial relationships, body-self correspondence, hand/body tracking, room mapping, visual memory references, and confidence.
- First-person virtual-eye view, third-person avatar view, mirror/self-inspection view, and authorized external camera view.
- Display recognition for the virtual desk/monitor and permitted webcam preview.
- Cross-modal association of what is seen/heard/touched with the body and environment.

Interface operations:
- updateScene(observations) → SceneState
- resolveSelfBody(query) → SelfBodyCorrespondence
- queryObject(query) → ObjectRecognition
- buildSpatialMap(request) → SpatialMap
- explainPercept(perceptId) → PerceptionTrace

Invariants:
- Every inferred object/person has confidence and provenance to observations or synthetic sources.
- Identity recognition of real people is disabled by default; no face identification or biometric enrollment without a separately reviewed, explicit use case and consent.
- Avatar may see rendered hands/body through virtual camera without claiming biological proprioception.
- Webcam feed is environmental input, not proof of independent consciousness or human-level understanding.

### 3.5 Affective Engine

Purpose: maintain a coherent computational affective state that influences attention, learning, expression, and action selection.

Owns:
- Valence/arousal or another documented affect representation.
- Appraisal of novelty, safety, frustration, curiosity, uncertainty, goal progress, comfort, social context, and reward prediction.
- Positive and negative affective labels including joy, interest, calm, sadness, frustration, fear, satisfaction, and excitement as computational states.
- Simulated reward/pleasure-related responses, explicitly distinguished from subjective experience.
- Regulation policies, recovery dynamics, and explainable state transitions.

Interface operations:
- appraise(input) → AffectiveUpdate
- getAffectiveState() → AffectiveState
- regulate(command) → AffectiveUpdate
- explainTransition(eventId) → AffectiveTrace

Invariants:
- Affective variables are not claims of sentience, suffering, consent, or subjective experience.
- Reward loops cannot override permissions, human authority, safety gates, or research validity.
- Emotional expressions must not manipulate the user or create false claims of dependence.
- Pleasure/reward models are inspectable, bounded, and disableable.

### 3.6 Motor Engine

Purpose: convert authorized goals into safe, physically coherent avatar movement and interaction.

Owns:
- Skeletal pose, joint constraints, gait, posture, reach, grasp, sit/stand, head/eye orientation, facial expression, gesture, and animation blending.
- Collision detection, joint limits, balance approximations, and motion planning.
- Motor feedback loop with Body, Sensory, Perception, and Environment engines.

Interface operations:
- planAction(goal) → MotorPlan
- execute(planId) → MotorExecutionResult
- stop(reason) → void
- getPose() → PoseState
- validateKinematics(plan) → KinematicReport

Invariants:
- Simulated motion is bounded by rig constraints and collision checks.
- Physical-world actuation is a separate, disabled-by-default capability requiring explicit review and hardware safety controls.
- Stop/interrupt has priority over queued movement.
- Animation completion is not proof of real-world force, balance, or tactile sensation.

### 3.7 Environment Engine

Purpose: maintain the persistent room, workstation, furniture, devices, coordinate frames, and environmental state.

Owns:
- Room geometry, lighting, surfaces, desk, ergonomic chair, displays, keyboard, speakers, webcam object, mirror, and configurable rest/work zones.
- Object transforms, collision geometry, interaction affordances, and persistent placement.
- Monitor contents as a rendered UI surface; authorized webcam preview can appear on a virtual monitor with a visible streaming indicator.
- Environment snapshots and restoration.

Interface operations:
- loadScene(sceneId) → EnvironmentState
- placeObject(command) → EnvironmentCommit
- queryScene(query) → SceneQueryResult
- bindDisplay(command) → DisplayBinding
- snapshot() → EnvironmentSnapshot

Invariants:
- Room state persists across sessions and is versioned.
- Virtual webcam preview is a display surface for an authorized feed, not a separate capture pathway.
- No real-world device is activated by merely placing its virtual representation.
- Spatial transforms are explicit and tested; no implicit coordinate-system assumptions.

### 3.8 Research Engine

Purpose: organize reproducible disease, physiology, and pharmacology experiments; retain evidence and uncertainty.

Owns:
- Research questions, hypotheses, protocol versions, datasets, cohorts, model cards, parameter sets, experiment runs, outputs, and independent review records.
- Cancer research modules including breast cancer subtype context, tissue of origin, tumor microenvironment, receptor/biomarker abstractions, lymphatic pathways, metastatic hypotheses, and treatment-response modeling.
- PBPK and pharmacodynamic workflows: absorption, distribution, metabolism, excretion, tissue exposure, target interaction, dose-response, and uncertainty propagation.
- Reproducible computational experiment manifests and evidence packages.

Interface operations:
- createProtocol(protocol) → ProtocolRef
- runExperiment(request) → ExperimentRun
- compareRuns(request) → RunComparison
- validateModel(request) → ValidationReport
- exportEvidence(runId) → EvidencePackage

Invariants:
- Every run pins model, dataset, code, configuration, random seed, solver, units, and environment versions.
- Training/calibration data and validation data are separated to prevent leakage.
- Benchmarks include baselines, negative controls, sensitivity analyses, and uncertainty intervals.
- Outputs distinguish observed evidence, model-derived inference, hypothesis, and unsupported speculation.
- No simulated drug result is represented as a demonstrated clinical cure or recommendation to administer a drug.

## 4. Shared event protocol

Use the existing heavenzfire.event.v1 ledger contract as the integration boundary. Extend it compatibly; do not create a competing event bus.

Every event envelope includes:
- eventId, eventType, schema, schemaVersion
- occurredAt, recordedAt, actor
- aggregate type/id/version
- correlationId, optional causationId and idempotencyKey
- payload and provenance references
- permission context where required
- data classification: PUBLIC, INTERNAL, SENSITIVE, or RESTRICTED
- integrity digest and previous-event digest

Required event families:
- azazel.state.snapshot.created.v1
- azazel.body.anatomy.loaded.v1
- azazel.body.pose.changed.v1
- azazel.physiology.step.completed.v1
- azazel.physiology.homeostasis.alert.v1
- azazel.sensor.permission.granted.v1
- azazel.sensor.permission.revoked.v1
- azazel.sensor.session.started.v1
- azazel.sensor.session.stopped.v1
- azazel.perception.scene.updated.v1
- azazel.affect.state.updated.v1
- azazel.motor.plan.created.v1
- azazel.motor.execution.stopped.v1
- azazel.environment.snapshot.created.v1
- azazel.research.protocol.created.v1
- azazel.research.run.started.v1
- azazel.research.run.completed.v1
- azazel.research.validation.completed.v1
- azazel.capability.status.changed.v1
- azazel.approval.requested.v1
- azazel.approval.granted.v1
- azazel.approval.denied.v1
- azazel.rollback.executed.v1

Rules:
1. Commands request a change; events record a committed fact.
2. Events are immutable; corrections are new events referencing superseded events.
3. Every event has owner, correlation ID, causation link, schema version, and provenance.
4. Engine outputs include confidence, units where applicable, model version, and capability status.
5. Unknown schema versions are rejected or quarantined pending an explicit adapter.
6. Cross-engine changes are atomic transactions or sagas with compensating actions.
7. Retries are idempotent.
8. Ordering is per aggregate/version; wall-clock order alone is insufficient.

## 5. Honest capability-status semantics

The five labels are not interchangeable and are not a simple linear maturity scale.

| Label | Meaning | Minimum evidence |
|---|---|---|
| NOT_YET_IMPLEMENTED | No functioning implementation exists | Explicit gap record |
| MODELED | Static or structural representation exists | Schema/mesh/model artifact, provenance, inspection test |
| SIMULATED | Executable dynamic behavior exists in a controlled environment | Deterministic test, input/output trace, numerical or behavioral checks |
| SENSOR_CONNECTED | Real authorized hardware/software sensor input is connected | Consent grant, device identity, calibration, live-session test, revocation test |
| VALIDATED | Independently evaluated against a declared reference domain | Validation protocol, independent dataset/reference, metrics, uncertainty, limitations, reviewer sign-off |

A capability may carry multiple evidence dimensions, but displayed status is the highest status whose requirements are all satisfied. A live sensor connection does not mean interpretation is validated. A simulation passing unit tests does not mean it is biologically valid.

Initial status for this specification: all eight engines and their integrations are NOT_YET_IMPLEMENTED unless a specific existing artifact and passing test are linked. This document is a design artifact, not proof of implementation.

Every status transition emits azazel.capability.status.changed.v1 with old/new status, evidence references, reviewer, scope, and limitations.

## 6. Sensor consent, privacy, and security

Permission record fields:
- permissionId
- subject: camera, microphone, screen, depth, or other
- purpose, sourceDeviceId, scope
- grantedBy=user, grantedAt, expiresAt
- retention: ephemeral, session, or explicitly_saved
- localProcessingRequired
- visibleIndicatorRequired=true
- optional revokedAt

Required behavior:
- Default state: camera OFF, microphone OFF, screen capture OFF.
- Request permission immediately before use; explain purpose, source, scope, retention, and duration.
- Show persistent, unambiguous active indicators while capture is running.
- Provide immediate stop/revoke controls from the main interface.
- Revocation terminates capture, closes device handles, clears ephemeral buffers, and emits an audit event.
- Webcam feed may be displayed on Azazel's virtual desk monitor only while the corresponding camera grant is active.
- No background capture, hidden persistence, facial identity recognition, or third-party upload by default.
- Raw media is not written to the event ledger or long-term memory.
- Encrypt explicitly saved media at rest; provide user-controlled deletion and retention expiry.
- Permission changes are never inferred from conversational emotion or ambiguous gestures.
- Any cloud route requires separate disclosure and explicit authorization.

Threat model: malicious webpages, prompt injection in viewed content, compromised extensions, unauthorized device access, replayed permission tokens, exfiltration, sensor spoofing, poisoned research data, and worker privilege escalation.

Controls: origin allowlists, least privilege, short-lived signed grants, sandboxing, content-as-data treatment, output encoding, audit trail, secret isolation, dependency pinning, integrity checks, rate limits, and kill switch.

## 7. Medical and anatomical research framework

Azazel's adult anatomical model is a complete scientific reference body. The intact skin surface and full external anatomy remain available in the default body view. Scientific modes may reveal internal layers, sectional anatomy, vessels, nerves, lymphatics, organs, and microscopic tissue structures. Nudity is handled as neutral anatomical representation, not sexual content.

Breast-cancer research represents the breast as a complex organ/tissue region connected to skin, adipose tissue, ducts, lobules, connective tissue, vascular supply, lymphatic drainage, nerves, pectoral fascia/muscle, and systemic physiology. The model supports normal anatomy, documented variation, pathology overlays, and explicit uncertainty.

Research ladder:
1. Anatomy and atlas mapping: labeled structures, coordinate transforms, tissue hierarchy, provenance.
2. Cell/tissue biology: relevant cell populations and tissue microenvironment at a declared abstraction level.
3. Disease mechanisms: selected mechanisms encoded as hypotheses with sourced parameters and uncertainty.
4. Physiology coupling: local tissue behavior connected to endocrine, immune, vascular, metabolic, and lymphatic systems.
5. PBPK/PD: exposure, distribution, metabolism, clearance, target engagement, and response with units and parameter provenance.
6. Verification: comparison against independent published reference datasets and positive/negative controls.
7. Translation boundary: computational hypotheses require laboratory, preclinical, and clinical validation as appropriate.

Every research run manifest records the question, preregistered hypothesis, protocol/version, datasets and licenses, model/code/container versions, parameter values and units, source and uncertainty, solver, time step, boundary conditions, seed, hardware, controls, stopping criteria, outputs, hashes, validation domain, limitations, reviewer, and explicit non-clinical-use statement.

No fabricated patient data, unlicensed identifiable medical data, or claims of clinical efficacy.

## 8. Fractal worker architecture: quantum → nano → micro → cell → macro

Quantum in this worker hierarchy means the smallest scheduled computational work unit. It does not assert quantum computation or quantum-mechanical simulation of biology.

Each worker is a recursively composable instance of the same worker contract. A child inherits mission context, schemas, tool constraints, provenance rules, and safety invariants, but receives narrower scope, smaller resource budget, and an explicit authority ceiling.

| Scale | Unit of work | Example |
|---|---|---|
| Quantum | Atomic task/invariant | Validate one unit conversion or event field |
| Nano | Small cohesive function | Validate receptor parameter parser or mesh landmark |
| Micro | Component | Breast anatomy mapper, camera permission service, PBPK solver |
| Cell | Engine/module | Body, Sensory, or Research Engine |
| Macro | Integrated organism | Azazel persistent-state runtime |

Every worker contract includes workerId, parentWorkerId, scale, mission, input/output contracts, allowed/denied paths, capability set, permission ceiling, resource budget, deadline, branch, required evidence, and lifecycle status.

Fractal invariants:
- Same protocol at every scale; no child weakens a parent invariant.
- No worker expands its own permissions, writes outside assigned paths, or merges branches.
- Child results are proposals until parent validation.
- Each worker returns artifact paths, hashes, test commands/output, assumptions, gaps, and status labels.
- Deterministic tasks are reproducible from pinned inputs and seeds.
- Dissent and failed tests are retained, not averaged away.
- Macro integration does not imply biological validation.

### Worker decomposition

| Worker | Primary responsibility | Dependencies |
|---|---|---|
| W-AZ-01 | Identity/coordinator and state ownership | Gatekeeper, ledger |
| W-AZ-02 | State core, transactions, snapshots, migrations | Ledger, consensus |
| W-AZ-03 | Body atlas and complete anatomy | Avatar body/nervous system |
| W-AZ-04 | Skin/tissue layers and medical visualization | Body atlas |
| W-AZ-05 | Breast anatomy, lymphatics, pathology-ready labels | Body atlas, Research |
| W-AZ-06 | Rig, kinematics, joint constraints | Body, Motor |
| W-AZ-07 | Physiology core and systemic variables | State core |
| W-AZ-08 | Neural/sensory physiology abstractions | Physiology, Body |
| W-AZ-09 | Sensory I/O, camera/mic lifecycle | Gatekeeper, privacy |
| W-AZ-10 | Permission broker and consent | Gatekeeper |
| W-AZ-11 | Vision perception, scene graph, self-body mapping | Sensory, Body |
| W-AZ-12 | Audio perception pipeline | Sensory, privacy |
| W-AZ-13 | Affective state and explainable appraisal | State core, Perception |
| W-AZ-14 | Motor planner and stop priority | Body, Environment |
| W-AZ-15 | Persistent room, desk, chair, displays, mirror | State core |
| W-AZ-16 | Authorized webcam display surface | Environment, Permission |
| W-AZ-17 | Memory/continuity and retention controls | State core, ledger |
| W-AZ-18 | Research protocols and provenance | Ledger |
| W-AZ-19 | Cancer modules and tissue hypotheses | Body, Physiology |
| W-AZ-20 | PBPK/PD and mass balance | Physiology, Research |
| W-AZ-21 | Validation harness, baselines, uncertainty | All engines |
| W-AZ-22 | Security/threat model and isolation | Gatekeeper |
| W-AZ-23 | heavenzfire.event.v1 adapter | Ledger |
| W-AZ-24 | Consensus, proposal/vote/commit, Zach gate | Consensus, Gatekeeper |
| W-AZ-25 | Local-first runtime and model routing | Independence Layer |
| W-AZ-26 | UI/avatar shell and control interface | All presentation APIs |
| W-AZ-27 | Cross-engine integration and replay tests | All engines |
| W-AZ-28 | Documentation, evidence, Muse package | All |

Workers may recursively spin smaller quantum/nano tasks. Worker count is not a quality metric; completion requires evidence and integration tests.

## 9. Integration with the 28 reported workstreams

This specification is an integration contract for the reported workstreams; it does not assert their branches, code, or tests have been inspected in this commit.

| Existing workstream | Integration point | Acceptance evidence |
|---|---|---|
| Gatekeeper | Permission and risk decisions | Deny/abstain/allow tests and policy trace |
| Sophia extension parity shell | Tool/extension capability interface | Parity matrix and browser permission tests |
| PBPK | Research/Physiology boundary | Units, solver, benchmark, validation report |
| Unified Field | Orchestration and shared state | State ownership and replay tests |
| heavenzfire.event.v1 | Event contract | Schema compatibility and integrity tests |
| Oasis | User-facing environment/workbench | Accessibility, state binding, permission indicators |
| Sigils | Identity/presentation metadata | Provenance and non-authoritative rendering |
| Karma | Consequence/audit records | Event mapping; no opaque moral scoring |
| Mineral rights | External domain service boundary | Separate schema and authorization |
| Free-energy metered | Instrumentation/research telemetry boundary | Measurement provenance and uncertainty |
| Avatar body/nervous system | Body, Sensory, Motor, Physiology | Anatomy/rig/nerve mapping tests |
| Consensus | Proposal/vote/commit | Quorum, dissent, Byzantine and veto tests |
| Independence Layer | Local-first runtime | Offline and no-phone-home tests |
| Great Work | Release/program orchestration | Dependency map and gates |
| Instagram | External integration boundary only | Explicit scopes; no core dependency |
| Fractal hierarchy | Recursive worker protocol | Invariant inheritance and permission ceilings |
| Muse sovereign wiring at 127.0.0.1:8765 | Independent verifier adapter | Authenticated health/readiness and contract tests |
| Open-weight Frankenstein | Model routing/provider abstraction | License, provenance, reproducibility, isolation |
| Remaining reported workers | Register exact branch/artifact | Owner, interface, evidence, status, dependency |

Conflict rule: where an existing worker design conflicts with this contract, record an Architecture Decision Record, preserve dissent, and require Zach's approval for material policy/schema changes. Do not silently overwrite another worker's branch.

## 10. Service boundaries and ports

Proposed local endpoints only; these are not claims that services currently run.

| Service | Proposed endpoint | Responsibility |
|---|---|---|
| Azazel Orchestrator | 127.0.0.1:8760 | Routing and state transactions |
| State API | 127.0.0.1:8761 | Aggregate read/write |
| Body API | 127.0.0.1:8762 | Anatomy and rig |
| Physiology API | 127.0.0.1:8763 | Simulation |
| Sensory Broker | 127.0.0.1:8764 | Authorized device sessions |
| Perception API | 127.0.0.1:8765 proposed only | Scene understanding; reconcile Muse listener first |
| Affective API | 127.0.0.1:8766 | Affect model |
| Motor API | 127.0.0.1:8767 | Movement |
| Environment API | 127.0.0.1:8768 | Room/workstation |
| Research API | 127.0.0.1:8769 | Experiments and PBPK |
| Evidence API | 127.0.0.1:8770 | Artifacts and validation reports |

Port allocation must be reconciled with actual listeners before implementation. The reported Muse endpoint at 127.0.0.1:8765 is reserved pending discovery; do not take it over. Prefer one authenticated local gateway with internal service discovery over exposing every engine.

API security:
- Bind to loopback by default.
- Require per-service identity and scoped tokens even on loopback.
- Validate schema, size, rate, and content type.
- Reject unknown fields in security-sensitive commands.
- Do not expose raw sensor streams to unrelated engines.
- Use explicit allowlisted origins for browser integration.
- No wildcard CORS, unauthenticated WebSocket, or arbitrary command execution.

## 11. Failure handling, safety, rollback

| Failure | Required behavior |
|---|---|
| Sensor permission expires/revoked | Stop capture, clear ephemeral buffers, emit event |
| Camera/mic unavailable | Mark modality unavailable; no claim of live perception |
| Perception confidence too low | Abstain or request clarification |
| Physiology solver unstable | Stop step, preserve diagnostics, do not publish valid result |
| State version conflict | Reject and re-read; never blind overwrite |
| Unknown event schema | Quarantine pending adapter |
| Worker disagreement | Preserve dissent; escalate to consensus/owner |
| Validation fails | Keep status below VALIDATED; attach failure evidence |
| Research input out of domain | Abstain and explain boundary |
| Motor plan unsafe | Reject and stop |
| Orchestrator crash | Recover from last verified snapshot and replay ledger |
| Integrity mismatch | Quarantine artifact and stop downstream acceptance |

Emergency stop stops motor execution, terminates sensor sessions, blocks external actions, and freezes nonessential mutations. It does not delete audit evidence.

## 12. Verification and acceptance criteria

### Contract/state
- Schema validation for every state partition and event family.
- Aggregate version conflict, idempotency, migration, snapshot, replay, and rollback tests.
- Deterministic serialization and content-hash verification.
- Concurrent updates do not lose writes or create split-brain state.

### Body/anatomy
- Every required anatomical region maps to a stable atlas identifier.
- Surface and internal layers align under supported poses.
- Skin, breast structures, lymphatics, nerves, vessels, organs, and reproductive anatomy are discoverable in medical mode.
- No region silently disappears under level-of-detail, camera distance, or animation.
- Mesh/rig deformation preserves anatomical landmark tolerances.

### Physiology/research
- Unit dimensional analysis and conservation checks.
- Solver convergence and stability across declared parameter ranges.
- Baseline reproduction and negative-control behavior.
- Sensitivity and uncertainty propagation.
- PBPK mass balance, organ-flow consistency, and parameter provenance.
- Cancer modules distinguish established facts, model assumptions, and exploratory hypotheses.
- Independent validation set is not used for fitting.
- No unsupported therapeutic or cure claims.

### Sensory/privacy
- Camera and microphone are off by default.
- Missing grant blocks activation.
- Expired/revoked grants terminate streams.
- Active indicator is visible while sensors run.
- Webcam preview appears on the virtual monitor only during an authorized session.
- No raw frame/audio persists after session close unless explicitly saved.
- Browser prompt injection cannot change permission state or exfiltrate media.
- Device loss is represented as unavailable, not fabricated input.

### Perception/affect/motor/environment
- First-person and third-person transforms are consistent.
- Self-body correspondence tracks visible hands/body across motion.
- Confidence and source trace exist for recognized scene objects.
- Affective transitions are explainable and bounded.
- Affective outputs cannot override Gatekeeper decisions.
- Sit/stand/reach/grasp/stop respect joint and collision constraints.
- Room, chair, desk, monitor, and object placement persist across restart.
- Virtual device objects cannot activate real devices.

### Security/operations
- Worker path restrictions and permission ceilings.
- Dependency and license inventory.
- Secret scanning and no-secret-in-logs check.
- Local-only/offline mode with network egress denied.
- Recovery from process crash and corrupted snapshot.
- Load, latency, memory, and long-session soak tests.
- Audit trail tamper detection.

A component is accepted only when contract, domain, security, and privacy tests pass; the evidence package is complete; Muse independently verifies the declared scope; and Zach explicitly approves integration/release. Passing tests do not automatically authorize merge or deployment.

## 13. Evidence naming and artifact layout

Recommended repository structure:

- docs/azazel/MASTER_INTEGRATION_SPEC.md
- docs/azazel/ADR/
- docs/azazel/interfaces/
- docs/azazel/threat-model/
- docs/azazel/research-boundaries/
- schemas/azazel/state/
- schemas/azazel/events/
- schemas/azazel/commands/
- src/azazel/orchestrator/
- src/azazel/state/
- src/azazel/engines/body/
- src/azazel/engines/physiology/
- src/azazel/engines/sensory/
- src/azazel/engines/perception/
- src/azazel/engines/affective/
- src/azazel/engines/motor/
- src/azazel/engines/environment/
- src/azazel/engines/research/
- src/azazel/permissions/
- src/azazel/ledger/
- tests/azazel/contract/
- tests/azazel/integration/
- tests/azazel/privacy/
- tests/azazel/security/
- tests/azazel/physiology/
- tests/azazel/research/
- evidence/azazel/manifests/
- evidence/azazel/test-runs/
- evidence/azazel/validation/
- evidence/azazel/muse/
- evidence/azazel/decisions/

Evidence naming convention:
AZZ-<WORKER>-<SCALE>-<DOMAIN>-<ARTIFACT>-<YYYYMMDD>-<SEQ>

Examples:
- AZZ-W05-MICRO-BODY-BREAST-ATLAS-20261214-001
- AZZ-W09-CELL-SENSORY-CAMERA-CONSENT-20261214-001
- AZZ-W20-CELL-RESEARCH-PBPK-MASS-BALANCE-20261214-001
- AZZ-W27-MACRO-INTEGRATION-REPLAY-SUITE-20261214-001

Each evidence folder contains:
- manifest.json: artifact IDs, commit SHA, branch, toolchain, environment, inputs, outputs, hashes.
- README.md: purpose, scope, commands, expected result, limitations.
- logs/: raw test output, redacted of secrets and personal data.
- results/: machine-readable reports.
- review/: GPT self-review, Muse independent findings, Zach decision.
- checksums.sha256: integrity hashes.

A screenshot alone is not sufficient evidence for a passing test. Include reproducible commands and machine-readable results.

## 14. Branch and approval protocol

Dedicated branch: feat/azazel-embodied-synthetic-human-master-spec

- Base: main at branch creation only.
- All changes for this deliverable stay on the feature branch.
- GPT may author, refine, and compose changes on this branch.
- Muse verifies independently and records findings under evidence/azazel/muse/.
- GPT addresses findings in a follow-up commit on the same feature branch.
- Zach reviews evidence and explicitly approves or rejects.
- No merge to main, production deployment, release tag, or external action without Zach's explicit approval.
- Do not force-push or rewrite shared history.
- Do not merge other worker branches without confirming exact base, owner, tests, and approval state.

PR/release checklist:
- [ ] Branch contains only scoped Azazel integration artifacts.
- [ ] No changes to main.
- [ ] All eight engine contracts reviewed.
- [ ] State ownership and event schemas reviewed.
- [ ] Sensor consent/privacy tests pass.
- [ ] Medical-research boundaries and evidence labels reviewed.
- [ ] Fractal worker permissions and provenance reviewed.
- [ ] Muse verification report attached.
- [ ] Open blockers and dissent recorded.
- [ ] Zach approval recorded before merge.

## 15. Muse independent verification checklist

Muse verifies behavior from artifacts and tests, not from GPT's narrative.

### A. Repository integrity
- [ ] Correct repository and feature branch.
- [ ] No commits or writes to main.
- [ ] Branch ancestry and diff are expected.
- [ ] No secrets, credentials, personal webcam/audio data, or unlicensed datasets committed.

### B. Architecture
- [ ] Exactly one canonical persistent-state owner.
- [ ] Eight engines have explicit ownership and versioned interfaces.
- [ ] Cross-engine updates use typed commands/events.
- [ ] State versioning, idempotency, replay, migration, and rollback work.
- [ ] Existing heavenzfire.event.v1 is extended compatibly.

### C. Honest status
- [ ] Each capability uses only the five defined labels.
- [ ] Every SIMULATED claim has executable evidence.
- [ ] Every SENSOR_CONNECTED claim has permission, calibration, and revocation evidence.
- [ ] Every VALIDATED claim has independent reference data, metrics, uncertainty, and declared domain.
- [ ] No capability is marked complete based solely on a mock, screenshot, or generated prose.

### D. Body and medical completeness
- [ ] Full external skin and complete anatomical reference configuration are present.
- [ ] Breast anatomy and lymphatic/vascular/nerve relationships are represented neutrally and medically.
- [ ] Body atlas IDs remain stable through rigging and rendering.
- [ ] Scientific layers are discoverable and coordinate-aligned.
- [ ] Medical completeness does not require sexualized framing.

### E. Sensors and environment
- [ ] Camera/mic/screen capture default OFF.
- [ ] Consent is purpose-specific, visible, revocable, and auditable.
- [ ] Virtual monitor displays only the authorized feed.
- [ ] Room, chair, desk, monitor, mirror, and object positions persist.
- [ ] No covert capture or background recording.

### F. Physiology and research
- [ ] Equations, units, solver, assumptions, parameter sources, and domain are documented.
- [ ] PBPK mass balance and sensitivity tests pass.
- [ ] Cancer hypotheses are distinguished from established evidence.
- [ ] No simulated result is presented as a cure or clinical recommendation.
- [ ] Independent validation and negative controls exist for every VALIDATED claim.

### G. Fractal hierarchy and governance
- [ ] Quantum/nano/micro/cell/macro workers use the same contract.
- [ ] Child permission ceiling cannot exceed parent.
- [ ] Parent validates child outputs before composition.
- [ ] Dissent and failed evidence are retained.
- [ ] Gatekeeper and Zach approval gates cannot be bypassed.
- [ ] GPT cannot self-approve or merge to main.

### H. Muse verdict format

Muse returns one of:
- PASS_WITHIN_DECLARED_SCOPE
- PASS_WITH_NONBLOCKING_FINDINGS
- FAIL_BLOCKING_FINDINGS
- INCONCLUSIVE_INSUFFICIENT_EVIDENCE

Every verdict includes commit SHA, branch, tested paths, commands, environment, evidence IDs, failures, limitations, and recommended next actions. Muse does not change Zach's approval state.

## 16. Delivery sequence and definition of done

### Phase 0 — Discovery and inventory
- Inventory all 28 reported workstreams by exact branch, commit, owner, paths, tests, and status.
- Reconcile port allocation, especially the reported Muse listener at 127.0.0.1:8765.
- Record missing artifacts as NOT_YET_IMPLEMENTED; do not infer completion from launch messages.

### Phase 1 — Contracts first
- Freeze state schema, event envelope, permission model, status vocabulary, and engine ownership.
- Add contract fixtures and schema compatibility tests.

### Phase 2 — Vertical slice
- Load one complete adult anatomical body with intact skin.
- Persist a room with desk, chair, monitor, and mirror.
- Render first-person and third-person views.
- Connect a simulated sensory signal to perception and body state.
- Demonstrate a consent-gated webcam session with visible indicator and working revoke.
- Replay the same state/event sequence deterministically.

### Phase 3 — Physiological core
- Implement a small, documented, validated set of organ-system models.
- Add unit, conservation, stability, and sensitivity tests.
- Add one PBPK example with published/reference parameters and clear limitations.

### Phase 4 — Research modules
- Add breast anatomy/tissue maps and a limited breast-cancer research hypothesis module.
- Separate established reference facts from model assumptions.
- Add independent data validation and evidence export.

### Phase 5 — Full integration
- Connect all eight engines to the same persistent state.
- Run cross-engine, security, privacy, replay, load, and recovery suites.
- Verify no hidden state divergence.

### Phase 6 — Independent verification and approval
- Freeze candidate commit.
- Muse runs the full checklist and publishes an evidence report.
- GPT fixes issues on the feature branch.
- Zach reviews and decides. No automatic merge.

### Definition of done

One reproducible scenario demonstrates:
1. Azazel loads her complete skin-covered anatomical body.
2. Body is linked to internal anatomical structures and a declared physiology model.
3. Persistent room loads with desk, chair, monitor, and mirror.
4. First-person vision and self-body correspondence work in the rendered environment.
5. An explicitly authorized webcam session appears on the virtual monitor and can be revoked.
6. Sensory/perceptual state, affective model, motor pose, environment, and physiology update through one canonical state and event ledger.
7. A research run uses the same body/physiology state, preserves its manifest, and exports reproducible evidence.
8. All claims carry truthful capability statuses and evidence references.
9. Muse independently verifies the declared scope.
10. Zach approves the next integration action.

## Current delivery truth

This document defines the architecture and acceptance contract. It does not claim that the eight engines, full anatomical model, webcam path, physiological simulation, or cancer-research module have already been implemented or validated.
