# Consent-First De-escalation Tabletop v0.1

**Status:** synthetic research and training prototype; disabled for live use.

## Contract

Scenarios use opaque identifiers matching `synthetic-[a-z0-9]{1,32}`, 2–8 synthetic participants, explicit consent, and per-participant fresh-consent flags for resumption. Each scenario explicitly records facilitator presence, pause, immediate safety concern, out-of-scope condition, support availability, and whether it is resuming after a pause.

The validator rejects non-synthetic inputs, nonconforming identifiers, unknown fields, malformed consent, and invalid booleans. Input JSON is limited to 64 KiB.

## Decision precedence

1. An explicitly reported immediate safety concern suspends dialogue and requires human handoff.
2. An explicitly reported out-of-scope condition (active threat, abuse, coercion, or other non-voluntary context) blocks dialogue and requires qualified human handoff.
3. Any refusal or withdrawal prevents starting or requires stopping.
4. A pause request pauses the session. Resumption requires fresh, explicit consent from every participant after the pause.
5. No accountable facilitator means the exercise does not start.
6. Without qualified support, the tool permits only low-stakes synthetic practice.
7. Only when all gates pass does the output permit voluntary practice dialogue.

This is a fixed workflow gate, not a prediction, diagnosis, threat assessment, or judgment about a participant.

## Output guarantees

- Human decision remains required; no person-level risk score or ranking.
- No automated contact, emergency dispatch, enforcement, or intervention.
- Consent and safety flags are explicit inputs, never inferred from language or behavior.
- Excessive JSON nesting is rejected; input size is bounded.
- Report output cannot overwrite its scenario input and uses a same-directory temporary file followed by atomic replacement.

## Non-goals

No real-person data, surveillance, sentiment inference, behavioral profiling, coercion, mediation of active abuse or threats, autonomous intervention, crisis triage, or claim of lives saved. This is not a live crisis or mediation service. Real-world cases require qualified local support and emergency services when someone may be in immediate danger.

## Run

    python -m unittest -v tests.test_deescalation_tabletop
    python tools/deescalation_tabletop.py programs/deescalation-tabletop-v0.1/examples/synthetic-dialogue.json --output deescalation-tabletop-report.json

Python standard library only; no network access. The sample and report are synthetic.
