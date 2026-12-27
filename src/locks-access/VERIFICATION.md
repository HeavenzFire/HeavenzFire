# IOT-21 — Verification Evidence

- Repository: HeavenzFire/HeavenzFire
- Worker branch: worker/iot-21-locks-access
- Base: main at 66180596f89f7fa2cdbfd37a0504a210920c09c4
- Scope: simulation-only Matter/Z-Wave lock policy, fail-closed behavior, one-shot human approval, and tamper-evident audit history.
- Test command: node --test src/locks-access/locks-access.test.cjs
- GitHub Actions run: [49406270044](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49406270044) — completed SUCCESS on commit 8dd536ea77d031005fb6678756ae841601f7f58f.
- Observed test result: 13 passed, 0 failed, 0 skipped (Node.js 22.23.5; Ubuntu 26.04; duration 78.85 ms).
- A runner post-checkout cleanup warning reports an existing repository submodule path `planetary-mesh-global` missing a URL in `.gitmodules`; the dedicated test step itself passed.
- Hardware/device verification: NOT RUN; no physical adapters are implemented or permitted.
- Independent Muse verification: pending.
- Zach approval: pending.
- Merge status: NOT MERGED. Do not merge to main without Muse verification and Zach approval.

## Evidence naming
IOT-21-locks-access_<repository>_<branch>_<commit>_<check>.txt

## Known limitations
- Simulation state is not physical lock state.
- No Matter/Z-Wave commissioning, cryptographic key handling, radio transport, vendor interoperability, mechanical egress, fire/life-safety, or hardware-in-the-loop validation.
- Audit hash chain is tamper-evident, not cryptographically signed or protected from full-file rewrite by a privileged attacker.
