# Consent-First De-escalation Tabletop v0.1

**Status:** synthetic research and training prototype; disabled for live use.
**Purpose:** rehearse voluntary dialogue boundaries, pause-and-review, and human handoff behavior.

## Contract

Every scenario is explicitly synthetic and contains:
- a unique scenario identifier;
- 2–8 synthetic participant identifiers and explicit consent states (yes, no, or withdrawn);
- whether an accountable facilitator is present;
- whether a pause was requested;
- whether an immediate safety concern was explicitly reported;
- whether qualified support is available.

The engine rejects non-synthetic inputs, real-person-style identifiers, unknown fields, malformed consent, and invalid booleans.

## Decision precedence

1. An explicitly reported immediate safety concern suspends dialogue and requires human handoff.
2. Any refusal or withdrawal prevents starting or requires stopping; no explanation is owed.
3. A pause request pauses the session; resumption requires fresh consent from everyone.
4. No accountable facilitator means the exercise does not start.
5. Without qualified support, the tool permits only low-stakes practice and explicitly excludes active threats, abuse, coercion, and immediate safety concerns.
6. Only when all gates pass does the output permit a voluntary practice dialogue.

This is a fixed workflow gate, not a prediction, diagnosis, threat assessment, or judgment about a participant.

## Output guarantees

- Human decision remains required.
- No person-level risk score or ranking.
- No automated contact, emergency dispatch, enforcement, or intervention.
- Consent and safety flags are explicit scenario inputs, never inferred from language or behavior.
- Outputs are training prompts, not instructions for managing a live emergency.

## Non-goals

No real-person data, surveillance, sentiment inference, behavioral profiling, coercion, mediation of active abuse or threats, autonomous intervention, crisis triage, or claim of lives saved. Real-world cases require appropriate qualified local support and emergency services when someone may be in immediate danger.

## Run

From repository root:

    python -m unittest -v tests.test_deescalation_tabletop
    python tools/deescalation_tabletop.py programs/deescalation-tabletop-v0.1/examples/synthetic-dialogue.json --output deescalation-tabletop-report.json

Python standard library only; no network access. The sample and report are synthetic.
