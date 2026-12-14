# W3-13.1 execution evidence

Date: 2026-12-14
Repository: HeavenzFire/HeavenzFire
Branch: worker/W3-13-sovereign-open-weight-moe

## Previous local baseline (measured)

- Node.js v22.16.0, local working tree, command: cd /tmp/w3-13.1 && npm test.
- 7 tests passed, 0 failed, 0 skipped; node:test duration 217.601879 ms.
- Those tests used deterministic fake Ollama HTTP responses, not real model inference.

## Added implementation (branch readback; runtime verification pending)

Latest observed branch commit: 9b791c9cadff4a3377b0e33d774cceacc7383571. GitHub compare reports this worker branch 31 commits ahead of main and 0 behind at the time of comparison. The branch has not been merged.

The Actions run lookup for the latest implementation commit returned no workflow runs. Therefore CI execution, pass/fail totals, and benchmark artifact are NOT VERIFIED. The workflow is committed, but a successful run is not claimed.

- FabricAdapter: loopback-only client for fabric /health, /v1/models, and /v1/chat/completions.
- PeerLinkAdapter: HTTPS-or-loopback controller client with hub health preflight, bearer-authenticated task submission and polling using the existing PeerLink task schema.
- SophiaAdapter: in-process adapter for SophiaRoom.snapshot() and verify(). It checks heavenzfire.sophia-room.v1, verifies the local evidence ledger, and rejects any state that enables physical actuation. This is not a network handshake because Sophia Room currently exposes a runtime module rather than an HTTP handshake API.
- Router now instantiates SignedLedger: Ed25519 signatures plus SHA-256 previous-event chaining. Private key is generated locally with mode 0600; keys are not committed. The signed ledger uses a separate default filename so it does not silently mix with the earlier unsigned hash-only journal; append refuses legacy/invalid chains or a changed signing identity.
- New mock contract tests cover fabric chat, PeerLink controller handshake/task round-trip, Sophia in-process handshake, signature verification, trusted-key mismatch, and tamper rejection.
- GitHub Actions workflow added for Node 22 mock tests and a synthetic 100-request router benchmark. CI run result and artifact metrics must be read back after workflow execution; not yet claimed here.

## Claims vs measured

| Claim | Evidence state |
|---|---|
| Earlier 7/7 prototype tests | Measured locally on prior working tree |
| Fabric adapter uses actual documented routes | Code inspected against repository fabric source; mock contract test authored, run pending |
| PeerLink adapter follows existing task schema | Code inspected against repository PeerLink source; mock contract test authored, run pending |
| Sophia handshake | In-process schema/ledger contract only; no network endpoint exists |
| Ed25519 ledger | Implementation added; new tests and CI run pending |
| Benchmark | Deterministic fake provider only; CI execution pending |
| Live Ollama/11820/PeerLink | Not measured in this environment |
| Zero egress | Not measured; no packet capture/firewall audit |
| Muse verification / Zach approval | Not received |
| Merge to main | Not performed; prohibited for this task |

## Runtime blockers and safe next checks

- On target Windows desktop, verify installed Ollama models and perform live generation using the existing fabric; do not kill/rebind 11820, 11800, 11434, 11801, 18990, or protected 8765 listeners.
- Configure the existing PeerLink hub token through its secret store; do not put it in repo or logs. Verify a real connected peer before claiming a successful task round trip.
- Sophia's runtime can be injected locally; a remote/network handshake requires an explicit HTTP API to be added to Sophia Room and reviewed separately.
- Run CI and record exact commit, run URL, test totals, and benchmark artifact output.
- Muse must independently verify and Zach must approve before any merge. No merge to main.
