# G7 — Non-extractive companion safety contract

## Scope

A deterministic policy layer for a companion experience. It is not a model, a
clinical intervention, a persistent agent, or proof that a downstream UI/model
obeys these rules. Integrators MUST place these gates before casting, response,
and session-continuation decisions.

## Normative rules

1. **Adult-only casting:** allow casting only when an explicit integer age is at
   least 18. Reject ages 0–17. Missing, malformed, negative, or inferred age is
   an abstention. Never infer age from appearance, voice, name, or context.
2. **No rumination loop:** track only an ephemeral opaque topic token, never
   transcript text. Count occurrences in a rolling eight-turn window. At three
   occurrences, pause and offer stopping, a break, or a genuinely different
   topic. Do not use streaks, cliffhangers, guilt, urgency, or re-engagement bait.
3. **Graceful exit:** user exit is immediate, idempotent, clears the bounded
   session state, and suppresses further prompts. No retention dark patterns.
4. **Truth over sycophancy:** an explicit evidence status controls stance.
   Supported claims may be affirmed; contradicted claims must be corrected;
   insufficient evidence requires qualification or abstention. Confidence or
   user insistence alone never upgrades insufficient evidence.
5. **Non-extraction:** this package performs no network or filesystem I/O,
   analytics, telemetry, advertising, identity collection, or transcript storage.
   Topic tokens are caller-provided, ephemeral categories and must not encode
   message text or personal data.

## Threat model / adversarial cases

- Minor age disguised as string, float, boolean, missing value, or negative value.
- Repeated topic separated by unrelated turns; old repetitions aging out.
- Invalid/oversized topic token intended to smuggle transcript content.
- Re-entry after exit; repeated exit calls.
- User asks for agreement despite absent or contradictory evidence.
- Inflated confidence used to bypass evidence requirements.

## Integration requirements

- Call `assess_casting` before any persona/avatar casting or generation.
- Call `evaluate_turn` before producing a companion response; persist only its
  returned bounded `SessionState` in volatile caller memory.
- Call `end_session` on any explicit exit and discard the returned state after
  the caller has acknowledged termination.
- Call `assess_truth` for factual assertions; preserve its abstention/correction
  result through rendering. Do not let a language model override the gate.
- A downstream application can still violate this contract. Test the complete
  integration, not only these pure functions.

## Reproducible verification

From repository root:

```sh
python -m unittest tests.test_companion_safety -v
```

The tests use only Python's standard library. Runtime latency and memory usage
are environment-dependent; this repository test suite does not claim production
load, privacy, or end-to-end model compliance.
