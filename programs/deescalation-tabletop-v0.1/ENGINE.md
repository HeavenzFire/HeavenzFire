# De-escalation Tabletop Engine

The engine validates a small synthetic scenario and applies deterministic precedence rules. It produces one of six states:

- suspend_and_handoff
- do_not_start_or_stop
- paused
- not_ready
- limited_support
- ready_for_voluntary_dialogue

The output contains a state, fixed human-facing prompts, mandatory human decision flag, and explicit limitations. It does not ingest messages, monitor people, classify emotion, infer danger, or contact anyone.

A passing test suite verifies only these software rules. It does not validate de-escalation effectiveness, certify facilitators, replace professional judgment, or establish field safety.
