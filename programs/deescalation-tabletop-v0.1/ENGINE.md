# De-escalation Tabletop Engine

The engine validates bounded synthetic scenarios and applies deterministic fail-closed precedence. It produces seven states: suspend_and_handoff, out_of_scope_handoff, do_not_start_or_stop, paused, not_ready, limited_support, and ready_for_voluntary_dialogue.

Resumption cannot return to the ready state unless every participant explicitly confirms fresh consent after the pause. An explicitly reported active threat, abuse, coercion, or other out-of-scope condition blocks voluntary dialogue. Identifiers are restricted to opaque synthetic tokens.

The engine reads no messages, monitors no people, classifies no emotion, infers no danger, and contacts no one. JSON input is capped at 64 KiB; report output cannot overwrite the input and is written using atomic replacement.

Passing tests verify software rules only. They do not validate de-escalation effectiveness, certify facilitators, replace professional judgment, or establish field safety.
