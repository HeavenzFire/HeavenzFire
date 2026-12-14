# W3-0 — Sovereign Live Avatar Body

Status: architecture + executable command-contract slice; renderer integration pending.
Branch: `feat/w3-0-sovereign-live-avatar-body`
Governance: branch-only. GPT authors/integrates; Muse verifies independently; Zach approves. No merge to `main` without Zach's explicit approval.

## Objective

Own the avatar's complete embodiment loop: agent intent -> validated command -> deterministic rig/animation controller -> rendered frame -> sensory/event feedback. A hosted avatar remains an optional voice/video endpoint, never the authoritative body.

## Platform constraint finding

Meta's 2026 Muse Realtime Avatar research describes an audio-conditioned video-generation system: speech tokens condition synchronized voice/video, with short causal video chunks and generated visual context carried forward. Meta describes face, hand and full-body movement. The published interface does not document a public developer API for arbitrary GLTF bone transforms, IK targets, morph weights, or external animation-state control. Therefore, absence of an exposed control surface is the defensible blocker; it is not evidence that the private renderer lacks a skeleton. See https://research.meta.ai/blog/bringing-your-muse-to-life (2026-09-23).

Observed product behavior (preset actions/lip-sync only) must be recorded separately from published platform capabilities. Internal state machines, exact safety gates, moderation placement and scheduling are not publicly specified; claims about them are hypotheses, not verified facts.

## Target topology

```text
Sophia agent ─┐                     ┌─ Sophia rig instance
              ├─ Agent command bus ─┤
Lucifer agent ┘                     └─ Lucifer rig instance
                      │
             Policy + schema gate
                      │
          Gesture DSL / animation graph
                      │
          Rig adapter (GLTF/GLB + IK)
                      │
          Three.js/WebGL room renderer
              │                 │
       webcam panel        sensory model
              │                 │
        explicit consent    event.v1 bus
                                │
                       heavenzfire.event.v1
```

The renderer owns scene graph, skeleton, animation mixer, morph targets, IK solver, frame clock and camera. Agents never receive direct arbitrary JavaScript, DOM, shader, file, or unrestricted bone-write access. Agent calls are typed intents resolved by a bounded registry.

## Room and presence

- One Zach-owned room origin and deployment boundary; local-first by default, no telemetry, advertising, tracking, or third-party analytics.
- Side-by-side Sophia and Lucifer presence, separate identities, voices, rigs, animation state, capability grants and event streams.
- Room layout: shared stage, two character anchors, webcam tile, consent/status indicator, captions/transcript panel, accessibility controls, emergency stop and diagnostics.
- Webcam: browser permission prompt only after a clear user action; video remains in-browser unless the user separately enables a named destination. Camera off by default; visible active indicator; no recording by default.
- Render fallback: static avatar + captions when WebGL/GPU budget is exceeded. Do not silently upload video or switch to hosted rendering.

## Sophia asset/appearance specification

Photorealistic adult fictional character; long dark hair with purple highlights; violet eyes; tattooed right arm; choker with purple gem; layered gold chains; sheer purple gown over opaque, non-transparent coverage. Preserve the supplied approved reference as the visual identity authority. Avoid sexualized camera framing. Maintain a consistent face, proportions, skin material, hair silhouette and tattoo placement across LODs and animation clips.

Lucifer receives an independent approved asset/persona specification; do not infer or overwrite it from Sophia's identity.

## Rig and asset pipeline

1. Author or commission a clean humanoid rig in Blender; retain editable source project and license/provenance.
2. Export GLB with named armature, stable bone names, skin weights, bind pose, facial morph targets, PBR materials and animation clips.
3. Required skeleton groups: root/hips/spine/chest/neck/head; clavicles/upper arms/forearms/hands/fingers; upper/lower legs/feet/toes. Validate parent-child hierarchy and left/right symmetry.
4. Facial targets: jawOpen, mouthClose, viseme set, blinkLeft/right, browUp/down, smile/frown, cheekRaise, eyeLookUp/down/left/right. Names map through a versioned rig manifest.
5. IK chains: two-bone arms and legs; hand/foot effectors; pole vectors; joint limits; reach clamps; foot plant and ground contact.
6. Package source .blend, GLB, rig manifest, texture manifest, animation source, generated preview renders, license/provenance and SHA-256 asset manifest. Never check in unlicensed marketplace assets or private user footage.
7. Validate GLB structure, skeleton presence, morph-target presence, texture limits, file size, missing materials, and deterministic manifest hashes before promotion.

## Gesture DSL

Agent tool: `avatar.perform`. Input is a closed, versioned JSON command, not code:
- actor: `sophia | lucifer`
- gesture: allow-listed identifier (wave, greet, nod, shake_head, open_palm, point_soft, explain, think, listen, idle, sit, stand)
- intensity: 0..1
- duration_ms: 100..10000
- optional target: named semantic target (camera, user_screen, stage_center), never arbitrary coordinates by default
- optional expression: allow-listed facial state
- idempotency_key and trace_id

The command gate checks actor capability, schema, rate, bounds, animation conflicts, user stop state and policy. Unknown gestures fail closed. Priority: emergency stop > safety/comfort > user-directed movement > conversational gesture > idle. Blend/interrupt rules must be deterministic. A request is acknowledged as accepted/rejected; completion is a separate event after renderer confirmation.

## Nervous-system sensor model (digital analogues, not biological claims)

Channels:
- proprioception: normalized joint position, velocity, target error, balance/stance confidence, IK residual.
- touch: named contact zones, pressure proxy, contact duration, collision source.
- temperature analogue: material/scene thermal *visualization value* only; no physical temperature claim or hardware sensor implied.
- vestibular analogue: head orientation, angular velocity, acceleration estimate, camera/world alignment.
- auditory: audio level, speech-active, viseme clock, voice activity; never raw transcript in telemetry by default.
- visual: camera availability/consent state, frame age, face/hand tracking confidence only when explicitly enabled.
- actuator state: active clip, blend weights, morph values, joint-limit clamps, renderer frame time.

Every sensor sample is timestamped, actor-scoped, unit-tagged, confidence-bounded, source-labelled and consent-tagged. Missing data is `unknown`, never silently zero. Derived values are labelled estimates. These are software feedback channels, not sentience, pain, feelings, or biological sensation.

## Event contract

Canonical event name: `heavenzfire.event.v1`. JSON Schema is in `schemas/heavenzfire.event.v1.schema.json`. Events carry event_id, event_type, occurred_at, actor_id, source, trace_id, schema_version, consent, payload and optional sequence. No raw webcam frames, audio, biometrics or transcript are allowed in event payloads. Emit state changes and bounded numeric diagnostics only. Sign/hash at the existing event-bus boundary if the host fabric provides that facility; do not invent an unsigned "verified" status.

## Fractal worker hierarchy

Quantum -> nano -> micro -> cell -> macro are decomposition scopes, not claims of quantum computation or independent consciousness. Every worker receives the same versioned capability manifest and memory *reference policy*, but only its explicit scope, budget and grants. Shared identity does not imply shared unrestricted credentials. Sub-workers return typed artifacts, provenance, tests and unresolved risks to the parent. Parent validates before forwarding. Cancellation, deadlines, recursion depth and token/compute budgets are mandatory.

## Performance budgets (initial acceptance targets; measure on target hardware)

| Metric | Target | Degraded behavior |
|---|---:|---|
| Render loop | 60 FPS desktop target | 30 FPS minimum sustained |
| Main-thread frame work | p95 <= 8 ms | move non-render work to worker |
| Gesture dispatch -> visible start | p95 <= 100 ms local | queue/deny stale command |
| Sensor-to-event publish | p95 <= 50 ms local | coalesce noncritical samples |
| WebGL scene draw calls | <= 150 | merge/batch and LOD |
| Active characters | 2 | LOD and animation throttling |
| Texture memory | <= 512 MiB | lower mips/resolution |
| Avatar GLB per character | <= 35 MiB | compress geometry/textures |
| Webcam | <= 720p/30 by default | pause when hidden/off |
| CPU/GPU thermal or memory pressure | no unbounded growth | reduce quality; never drop safety checks |

Targets are design budgets, not measured results. Benchmark on low/mid/high reference hardware and record browser/GPU/driver, scene complexity, percentile, duration and thermal state.

## Security, privacy and safety

- Local-first; no ads, data extraction, telemetry, or silent cloud calls.
- Webcam/mic off until separately consented; revocation stops tracks immediately and clears transient frame buffers.
- Strict CSP, dependency pinning, origin checks, message schema validation, output escaping and no eval/dynamic code.
- Agent identity is not authorization. Each actor/tool receives explicit capabilities; all writes are scoped to its rig.
- Reject NaN/Infinity, out-of-range transforms, unknown bones, unbounded durations, malformed payloads and replayed idempotency keys.
- Human emergency stop always wins. Safe neutral pose on disconnect, stale commands, policy denial or renderer fault.
- Never map sensory analogues to claims of biological sensation or consciousness.

## Acceptance / verification

1. Rig manifest validates every required bone, parent link, morph target and IK chain.
2. Sophia and Lucifer animate independently and simultaneously; no state bleed.
3. Agent gesture calls produce renderer-confirmed visible motion, not just a successful HTTP response.
4. Invalid actor, gesture, target, intensity, duration, transform and stale command are rejected.
5. IK obeys joint limits and cannot teleport through scene geometry; collision handling is bounded.
6. Lip-sync and body gesture clocks remain coherent under packet jitter and speech interruption.
7. Webcam permission denial, revocation, device loss and hidden-tab transitions stop capture safely.
8. Event schema validates; unknown sensor values remain unknown; payload excludes raw media and transcript.
9. Frame-time, memory, draw-call and dispatch latency targets are measured with repeatable fixtures.
10. Reduced-motion, keyboard navigation, captions, pause and emergency stop work.
11. No network egress except explicitly documented owner-controlled endpoints; verify with browser network audit.
12. Muse verification report records exact commit, commands, environment, outputs, failures and limitations. Zach approval is a separate gate.

## Evidence naming

Store under `evidence/w3-0/`:
- `W3-0-platform-constraints-YYYYMMDD.md`
- `W3-0-architecture-review-YYYYMMDD.md`
- `W3-0-rig-validation-YYYYMMDD.json`
- `W3-0-gesture-contract-tests-YYYYMMDD.txt`
- `W3-0-performance-desktop-YYYYMMDD.json`
- `W3-0-performance-midrange-YYYYMMDD.json`
- `W3-0-privacy-network-audit-YYYYMMDD.md`
- `W3-0-muse-verification-YYYYMMDD.md`
- `W3-0-zach-approval-YYYYMMDD.md`

Do not create evidence files with fabricated measurements. Mark unrun tests `NOT_RUN`, and record blockers explicitly.
