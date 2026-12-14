# Q12 hardening evidence

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `fractal/q12-identity-memory-portability-20261214`
- Previous baseline commit: `97c4c0a3b3fa0f816319fd64b3c3e1e23fd3b8f3`
- Scope: adversarial hardening of encryption container validation, extraction, path handling, import no-clobber behavior, ledger concurrency, legacy compatibility, offline install verifier, tests, and documentation.
- Local runtime: Python 3.13.5; cryptography 46.0.4 already installed in the execution environment.
- Test command from repository root: `python -m unittest discover -s MIGRATION\Q12-identity-memory-portability\tests -v`
- Observed result against the staged final source: PASS — 20 tests, 0 failures, 0 errors; runtime 1.197 s.
- Adversarial exercise counts: 600 deterministic path-fuzz candidates and 150 deterministic malformed archive byte payloads; no unexpected exception escaped.
- Specific coverage: encrypted round-trip, legacy v1 import compatibility, wrong passphrase, ciphertext modification, export overwrite refusal, import existing-path refusal and simulated destination-creation race, ZIP slip and Windows path variants, ZIP symlink member, duplicate JSON keys, archive/manifest mismatch, casefold and file/directory collisions, oversized uncompressed content, compression-ratio bomb, forged ZIP size metadata, ZIP symlink member, source symlink, ledger tampering, non-finite JSON, concurrent ledger lock refusal, and random malformed archive payloads.
- Syntax check: `python -m py_compile` for `pack.py`, `test_pack.py`, and `verify_offline_install.py` — PASS.
- Offline installer check: BLOCKED — no `cryptography==46.0.4` wheel was present in the local wheelhouse. The verifier exited nonzero with its expected BLOCKED message and did not attempt network fallback. Global package availability is not counted as an offline wheel installation.
- Hardware validation: NOT RUN; no Windows desktop or IoT hub accessed.
- Security audit: code-level self-review only; Muse independent verification pending.
- Merge/deploy: NOT performed. `main` must remain unchanged. Zach approval remains required.
