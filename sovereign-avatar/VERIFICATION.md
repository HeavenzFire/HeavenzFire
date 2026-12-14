# W3-0 Verification Record

Current status: `NOT_RUN` — this GPT session can author repository artifacts through GitHub, but cannot execute the repository's local browser/WebGL runtime or verify a physical webcam/rig on target hardware.

## Automated contract test

Run from repository root:

```sh
node --test sovereign-avatar/contracts.test.mjs
```

Expected coverage: valid gesture, unknown fields, intensity/duration bounds, emergency stop, actor grants, unknown sensor semantics, malformed sensor values, event consent and raw-media rejection.

## Muse independent verification checklist

- [ ] Confirm exact branch and commit; confirm no changes were made to main.
- [ ] Run Node contract tests; attach raw output and runtime version.
- [ ] Validate event schema with a standards-compliant JSON Schema 2020-12 validator.
- [ ] Verify gesture command allow-list, rate limits, idempotency, actor isolation and emergency-stop precedence.
- [ ] Inspect renderer implementation for arbitrary code paths, direct DOM access and unrestricted bone writes.
- [ ] Load Sophia and Lucifer GLBs; verify rig manifest, bone names, morph targets, IK chains and asset provenance.
- [ ] Exercise simultaneous dual presence, interruption, reconnect, renderer crash and safe-neutral fallback.
- [ ] Exercise camera permission denial/revocation/device removal; verify capture stops and no frames persist.
- [ ] Measure frame-time percentiles, memory, draw calls, dispatch latency and sensor event latency on named hardware.
- [ ] Capture network audit proving no unapproved egress, analytics, advertising or telemetry.
- [ ] Report failures and unverified items. No "pass" without raw evidence.

## Zach approval gate

- [ ] Review platform-constraint wording and distinguish published facts from inference.
- [ ] Review persona/asset specification and approve final reference asset.
- [ ] Review data-flow diagram, webcam consent and retention policy.
- [ ] Review security findings, test evidence and performance reports.
- [ ] Explicitly approve merge in writing. Until then, branch remains isolated.

## Evidence integrity

Evidence files must contain the exact commit SHA, date/time, tool versions, command, exit status, raw output or artifact hash, hardware/browser details where relevant, and reviewer identity. Never replace `NOT_RUN` with `PASS` without a recorded run.
