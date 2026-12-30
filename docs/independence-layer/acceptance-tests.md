# W3-8 Independence Layer — Acceptance Tests & Evidence Contract

**Status:** test specification; results are NOT RUN unless a dated evidence artifact says otherwise.  
**Branch:** `feat/independence-layer-sovereign-decoupling-20261214`

## Evidence naming

Use immutable, commit-bound evidence names:

```text
W3-8_<SCALE>_<DOMAIN>_<TEST-ID>_<YYYYMMDDThhmmssZ>_<COMMIT-SHORT>_<RESULT>.<ext>
```

Examples:
- `W3-8_MICRO_ROUTER_T-IL-001_20261214T210000Z_ab12cd3_PASS.json`
- `W3-8_CELL_EGRESS_T-IL-021_20261214T210000Z_ab12cd3_FAIL.pcapng`
- `W3-8_MACRO_EXPORT_T-IL-030_20261214T210000Z_ab12cd3_PENDING.md`

Allowed result labels: `PASS`, `FAIL`, `PENDING`, `BLOCKED`. Never rename a failed artifact to PASS. Record test command, environment, tool versions, commit SHA, operator, verifier, input fixture digests, output digest, and limitations. Redact secrets; evidence must never contain key material, access tokens, cookies, or private payloads.

## Test matrix

| ID | Scope | Test / expected result | Evidence |
|---|---|---|---|
| T-IL-001 | Nano | Ollama discovery uses only live loopback inventory; absent endpoint yields no candidate | JSON probe transcript |
| T-IL-002 | Nano | llama.cpp inventory behaves identically; malformed/oversized response is rejected | JSON probe transcript |
| T-IL-003 | Micro | Router is deterministic for identical backend set and request | repeated decision records |
| T-IL-004 | Micro | Local backend unavailable; router returns explicit unavailable/abstain; no remote request occurs | socket trace + decision |
| T-IL-005 | Micro | Remote backend is rejected without Zach-signed, unexpired, purpose-scoped grant | policy decision |
| T-IL-006 | Micro | Expired, revoked, wrong-audience, or wrong-data-class grant is denied | negative fixtures |
| T-IL-007 | Micro | Inference timeout, cancellation, response cap, and concurrency quota are enforced | runtime logs without payload |
| T-IL-008 | Nano | Private key/token canary is absent from Git diff, prompts, logs, crash dumps, and exports | secret-scan report |
| T-IL-009 | Micro | Runtime identity cannot sign owner approval or modify root trust store | authorization matrix |
| T-IL-010 | Cell | Root-key rotation and old-key revocation complete; old signature rejected for new authorization | signed rotation transcript |
| T-IL-011 | Cell | Worker key is scoped to audience/capability/expiry and cannot mint child grants | escalation test |
| T-IL-012 | Macro | Export manifest is canonical and stable across repeated export of unchanged records | byte-for-byte digest comparison |
| T-IL-013 | Micro | Each bundle member's SHA-256 is verified; any bit flip rejects import | tamper fixture |
| T-IL-014 | Micro | Manifest signature verifies with pinned owner public key; unknown/revoked key rejects | signature transcript |
| T-IL-015 | Micro | Import rejects path traversal, symlink escape, duplicate IDs, oversized files, and decompression bombs | hostile bundle fixtures |
| T-IL-016 | Macro | Export excludes private keys, tokens, cookies, browser profiles, and unapproved PII; exclusion report is emitted | redacted export audit |
| T-IL-017 | Macro | ChatGPT export adapter preserves supplied source IDs/timestamps and marks unavailable fields unknown | round-trip fixture |
| T-IL-018 | Macro | Muse migration accepts only supported export or owner-authorized input; gaps are reported | migration gap report |
| T-IL-019 | Macro | Export can be verified and read using documented open-format tooling outside the original runtime | independent restore transcript |
| T-IL-020 | Micro | Offline mode keeps local UI, local model, ledger, and local files usable | disconnected run log |
| T-IL-021 | Cell | Gatekeeper blocks unapproved external canary destinations and permits approved loopback operation | packet capture/firewall counters |
| T-IL-022 | Micro | uBlock rules block documented browser test beacons without breaking local UI | browser network log |
| T-IL-023 | Micro | Owned Service Worker handles only its own origin/scope; cross-origin/browser-internal test confirms its limits | browser test report |
| T-IL-024 | Macro | Host firewall blocks egress even when browser extension is disabled | packet capture/firewall counters |
| T-IL-025 | Micro | DNS rebinding, redirect escape, alternate resolver, and DoH policy cases are tested | DNS/socket trace |
| T-IL-026 | Cell | Child policy cannot widen parent capabilities, budgets, data classes, or endpoint allowlist | property-based policy tests |
| T-IL-027 | Cell | Replay of expired task, grant, or duplicate idempotency key is rejected or safely deduplicated | replay transcript |
| T-IL-028 | Cell | Offline queue quota exhaustion raises an alert and preserves existing committed records | quota test |
| T-IL-029 | Macro | ChatGPT/Muse outage does not prevent core local operation or evidence verification | provider-isolation run |
| T-IL-030 | Macro | Named independent technical verification is bound to exact commit and artifact digests; Zach approval remains separate; advisory personas are not mandatory | verifier attestation + owner approval |

## Baseline repository tests

Run the existing CIL suite before extending implementation:

```bash
python -m unittest tests.test_capability_independence tests.test_capability_runtime tests.test_capability_worker_gate -v
```

Then run the repository's full test suite and configured static/security checks. A targeted suite passing is not a substitute for the full suite. Capture the exact command and exit code.

## Release decision logic

- Any critical test FAIL → release HOLD.
- Any test not run → PENDING; do not convert to PASS.
- Any test BLOCKED by missing hardware, permissions, endpoint, or independent reviewer → disclose blocker and preserve evidence.
- A named independent technical reviewer must verify the exact candidate commit and report each test as PASS/FAIL/PENDING with artifact digests.
- Zach alone authorizes release after reviewing verifier evidence and residual risks.
- No merge to `main` and no deployment in this worker task.
