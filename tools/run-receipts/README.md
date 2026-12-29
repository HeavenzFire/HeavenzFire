# Completed P0 run-receipt collector

Zero third-party dependencies; Node.js 18+ and built-in modules only. Live collection uses read-only GitHub Actions REST endpoints and does not access credentials or mutate workflows.

```sh
node tools/run-receipts/run-receipts.cjs --repo HeavenzFire/HeavenzFire --branch hardbake/local-orchestrator-dots --output run-receipts.json
node tools/run-receipts/run-receipts.cjs --verify run-receipts.json
node --test tools/run-receipts/run-receipts.test.cjs
```

Collects completed P0 launch/cascade/sweep runs, then their artifacts whose names contain `receipt` or `launch`. Run and artifact arrays are sorted deterministically. GitHub's artifact `digest` (SHA-256 of the archive) is retained and format-checked; when an embedded receipt object is supplied in offline JSON input, its canonical payload SHA-256 is recomputed and verified. Optional Ed25519 signatures on artifact descriptors or embedded receipts are verified when present; a signature without a trusted public key is a finding.

Report schema: `heavenzfire.run-receipt-collector.v1`. Report SHA-256 covers canonical JSON excluding `integrity`.

Exit codes: `0` all collected P0 runs have valid matching artifacts; `1` collection succeeded but findings exist (missing artifacts, malformed digests, invalid embedded receipts/signatures); `2` usage, input, GitHub, or report-verification failure.

Offline fixtures may be an array of completed workflow runs, each with an `artifacts` array, or an object with `workflow_runs`.
