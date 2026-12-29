# Ollama sampled inference fail-closed proof

Executed directly in the isolated Linux sandbox with Node v22.16.0 on 2026-12-29.

- 100 synthetic completed Dot assignments supplied to the sampler.
- Probe: `GET http://127.0.0.1:11434/api/tags`.
- Ollama was unavailable (connection failure); model presence could not be established.
- Fail-closed outcome: zero `/api/generate` requests, zero inference events, one probe failure, no model pull.
- Ed25519 detached signature verified against the exact bytes of `proof.json`; SHA-256 is recorded in `verification.json`.
- Unit tests cover unavailable Ollama, absent model, 100-request cap, and non-loopback rejection.

This is an honest unavailable-provider proof, not evidence of successful model inference.
