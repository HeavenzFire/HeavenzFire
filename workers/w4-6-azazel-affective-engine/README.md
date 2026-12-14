# W4-6 — Azazel Affective Engine

**Status:** reference implementation and deterministic unit tests added on this feature branch. Not merged. No claim of consciousness, sentience, subjective feeling, or biological emotion.

## Scope and epistemic boundary

This component computes **modeled affective state** from explicitly supplied events and context. It does not establish that Azazel feels anything. Terms such as *joy*, *fear*, or *sadness* are compact labels for appraisal patterns, not reports of inner experience. The engine has no access to hidden user state and must not infer a person's emotion from appearance, voice, or physiology without a separately authorized sensing component and explicit consent.

## Model

1. **Appraisal:** score goal congruence, novelty, controllability, certainty, and social relevance in [-1, 1] or [0, 1] as documented in the API.
2. **Core affect:** valence in [-1, 1], arousal in [0, 1], plus a confidence value. These are computational coordinates, not measured human physiology.
3. **Label:** deterministic rule-based label derived from the core affect and appraisal; labels are descriptive metadata only.
4. **Endocrine coupling:** optional *abstract control signals* (stress/load, recovery, activation) normalized to [0, 1]. These are not hormone concentrations, PBPK values, clinical measurements, or medical predictions. Any physiological simulator must consume them through a separately validated adapter with explicit units and provenance.
5. **Expression:** face/voice/body intent weights are generated only as proposals. A renderer or actuator must independently enforce consent, safety, and capability policy.
6. **Memory consolidation:** candidate salience is computed deterministically. Persistence is off by default; caller must explicitly opt in and provide a retention policy. The engine itself stores no history and performs no background collection.

## Privacy, safety, and consent

- No sensors, camera, microphone, network, telemetry, filesystem, or persistent storage are accessed by this module.
- Input events must be purpose-limited and supplied by an authorized caller.
- Expression output is suppressed unless the caller passes an explicit consent grant for that modality.
- No manipulative expression objective, emotional dependency optimization, or covert affect inference is supported.
- Do not use the model for diagnosis, treatment, employment, credit, policing, or other consequential decisions.
- Memory candidate output is ephemeral. Persistence requires explicit user consent and caller-owned retention/deletion controls.
- Clamp and reject invalid numeric inputs; never treat missing data as certainty.

## Local validation

Run from this directory with Node.js 20 or newer:

```sh
node --test
```

The tests cover bounds, deterministic appraisal, neutral defaults, consent suppression, memory opt-in, and absence of external side effects.

## Integration contract

- Input: structured event + optional appraisal context + optional consent grants.
- Output: immutable modeled state, expression proposal, endocrine control signals, and an ephemeral memory candidate.
- Callers should timestamp and version inputs at their own boundary, preserve provenance, and never represent model outputs as sensed facts.
- Integration with W4-2 physiology, W4-4 sensory channels, W4-5 environment perception, and OASIS/Sophia must use typed adapters. No implicit sensor access or cross-module write is permitted.

## Honest completion status

- [x] Model and API contract
- [x] Reference implementation
- [x] Deterministic automated tests
- [ ] Muse verification
- [ ] Zach approval
- [ ] Cross-worker integration and system-level validation
- [ ] Merge authorization (not performed; main untouched)
