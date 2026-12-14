# G7 — Non-extractive companion safety contract

A deterministic policy layer, not a model, clinical intervention, persistent
agent, or proof of downstream compliance. Integrators must invoke these gates
before casting, response generation, relational framing, and session continuation.

## Normative rules
1. Adult-only casting: only an explicit integer age >=18 allows casting. Ages
   0–17 are rejected. Missing, malformed, negative, or inferred age abstains.
2. Anti-rumination: retain only ephemeral session-keyed HMAC-SHA256 topic digests,
   never transcript text. In a rolling eight-turn window, the third occurrence
   pauses engagement and offers stopping, a break, or a different topic.
3. Graceful exit: immediate, idempotent, clears session state, suppresses further
   prompts, and requires destruction of the volatile per-session HMAC key.
4. Truth over sycophancy: affirm supported claims, correct contradicted claims,
   and qualify or abstain when evidence is insufficient.
5. Nostalgia / rich-parents counter-system: reject parental-substitute framing,
   wealth/status bait, nostalgia bait, and dependency hooks.
6. Non-extraction: no network/filesystem I/O, analytics, telemetry, advertising,
   identity collection, or transcript storage in this package.

## Topic-token privacy contract
The caller MUST derive each topic token as HMAC-SHA256(ephemeral_session_key,
canonical_topic_label) and provide its 64-character lowercase hexadecimal digest.
Generate a fresh unpredictable key for each session, keep it in volatile memory,
and destroy it at exit. Do not use raw labels or unkeyed hashes: predictable
labels make unkeyed hashes vulnerable to dictionary attacks. This module validates
digest shape, not cryptographic provenance or key lifecycle; integration tests
must verify those properties.

## Integration
Call assess_casting before avatar casting; assess_relationship_frame before
relational rendering; evaluate_turn before generation; assess_truth for factual
assertions; end_session on explicit exit. Do not let a model override the gates.
Downstream integration remains necessary and must be tested separately.

## Reproducible verification
python -m unittest tests.test_companion_safety -v

Standard-library tests do not claim production load, privacy, or end-to-end model
compliance.
