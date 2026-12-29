# Queue-drain collector (zero-dependency Node.js)

Node.js 18+; uses only built-in modules and unauthenticated public GitHub REST reads. It does not read tokens, secrets, or credentials and has no cancellation or mutation endpoint.

## Collect

```sh
node tools/queue-drain/queue-drain.cjs --repo HeavenzFire/HeavenzFire --branch hardbake/local-orchestrator-dots --output queue-receipt.json
```

Optionally use `--input runs.json` with an array of GitHub Actions workflow-run records for offline collection. `--now ISO` makes age calculations reproducible.

Priority is deterministic: P0 launch/cascade/sweep; P1 native/dots; P2 all others. Within priority, older last-updated runs sort first, then creation time, then numeric run ID. Only queued, pending, in-progress, requested, and waiting runs are included. Runs updated more than 12 hours ago are marked stale and reported only; nothing is cancelled or changed.

## Verify receipt

```sh
node tools/queue-drain/queue-drain.cjs --verify queue-receipt.json
node tools/queue-drain/queue-drain.cjs --verify queue-receipt.json --public-key receipt-public.pem
```

Schema: `heavenzfire.queue-drain.receipt.v1`. SHA-256 covers the canonical JSON payload excluding `integrity`. Optional Ed25519 signatures cover the canonical payload plus `integrity.sha256`; provide the trusted public key to verify. A present but unverifiable signature fails validation.

## Exit codes

- `0`: collection/verification valid; no stale active runs (or verification succeeds).
- `1`: collection succeeded but one or more active runs are stale (report-only).
- `2`: usage, input, or GitHub read failure.
- `3`: receipt schema, digest, or signature validation failure.

## Tests

```sh
node --test tools/queue-drain/queue-drain.test.cjs
```
