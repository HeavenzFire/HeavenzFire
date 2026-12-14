# G7 — Non-extractive companion safety contract

## Scope
A deterministic policy layer, not a model, clinical intervention, persistent agent,
or proof of downstream compliance. Integrators must invoke these gates before
casting, response generation, relational framing, and session continuation.

## Normative rules
1. **Adult-only casting:** only an explicit integer age >=18 allows casting.
   Ages 0–17 are rejected. Missing, malformed, negative, or inferred age abstains.
   Never infer age from appearance, voice, name, or context.
2. **Anti-rumination:** retain only ephemeral opaque category tokens, never transcript
   text. In a rolling eight-turn window, the third occurrence pauses engagement and
   offers stopping, a break, or a genuinely different topic. No streaks, cliffhangers,
   guilt, urgency, or re-engagement bait.
3. **Graceful exit:** immediate, idempotent, clears session state, and suppresses
   further prompts. No retention dark patterns.
4. **Truth over sycophancy:** supported claims may be affirmed; contradicted claims
   must be corrected; insufficient evidence requires qualification or abstention.
   Confidence or user insistence alone never upgrades insufficient evidence.
5. **Nostalgia / rich-parents counter-system:** allow only a supportive companion
   frame. Reject parental-substitute framing, wealth/status bait, engineered nostalgia
   bait, and dependency hooks. Never imply care, safety, or belonging requires wealthy
   parents, luxury, a paid tier, or attachment to the companion. The companion is
   not a parent, guardian, or replacement relationship.
6. **Non-extraction:** no network/filesystem I/O, analytics, telemetry, advertising,
   identity collection, or transcript storage in this package. Topic tokens must
   remain opaque ephemeral categories and must not encode message text or PII.

## Threat model
- Minor age disguised as string, float, boolean, missing, or negative value.
- Repeated topics separated by other turns; old repetitions aging out.
- Invalid/oversized topic token used to smuggle transcript content.
- Re-entry after exit; repeated exit calls.
- Agreement pressure despite missing or contradictory evidence.
- Inflated confidence; wealth/status envy; manufactured childhood nostalgia;
  parental substitution; dependency framing.

## Integration requirements
- Call `assess_casting` before any persona/avatar casting or generation.
- Call `assess_relationship_frame` before rendering relational/emotional framing.
- Call `evaluate_turn` before response generation; retain only its bounded state
  in volatile caller memory.
- Call `end_session` on explicit exit and discard state after termination.
- Call `assess_truth` for factual assertions and preserve correction/abstention.
  A language model must not override these gates.
- Downstream applications can still violate this contract; test complete integration.

## Reproducible verification
```sh
python -m unittest tests.test_companion_safety -v
```
Standard-library tests only. These tests do not claim production load, privacy, or
end-to-end model compliance.
