# ZDH 8GB self-hosted inference — private controller

## Ownership boundary

- Public application repository: `HeavenzFire/HeavenzFire` (stays public).
- Private runner-controller repository: `HeavenzFire/Enki` (verified private).
- Public implementation branch: `feat/owned-floor-runtime-sync-20261228`.
- Private controller branch: `feat/zdh-runner-control-bootstrap-20261229`.
- ZDH runner registration must exist only at repository scope in private Enki. Never register it against the public application repository or a broad organization runner group.
- No runner registration, Cloudflare deployment, Supabase migration, or real inference has yet been verified.

## Workflow design

The private controller branch contains `.github/workflows/zdh-inference.yml`. It is branch-only and will not be dispatchable until Zachary explicitly approves a PR to Enki's default branch.

The workflow:
- Requires the exact full SHA of `feat/owned-floor-runtime-sync-20261228` and rejects a moved branch.
- Requires the manual confirmation input `RUN` and an owner-triggered workflow dispatch.
- Uses the private repository's self-hosted labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`.
- Enforces one workflow at a time with a singleton concurrency group.
- Checks 8GB-class RAM and at least 2048 MB free before checkout; it does not kill processes.
- Checks all named model entries against already-installed Ollama models; it does not download models.
- Runs regression tests before inference.
- Executes the sixteen named role brains sequentially with maximum parallelism one.
- Exports redacted receipts; secret values and model response text are excluded.
- Attempts Supabase sync only when owner-configured values are present, then verifies job and receipt readback.
- Does not deploy Cloudflare, apply SQL migrations, push commits, or merge branches.

## Owner setup and revocation

1. Review the private Enki controller branch.
2. Only after explicit approval for the specific PR, merge the workflow into Enki's default branch.
3. In Enki → Settings → Actions → Runners, register exactly one ZDH repository-level runner. Use the labels listed above. Keep its process under Zachary's Windows account and owner-controlled session.
4. Configure `SUPABASE_URL` and `SUPABASE_OWNER_ID` as Enki repository variables; configure `SUPABASE_SERVICE_ROLE_KEY` only as an Enki repository secret. Do not print secret values.
5. Deploy the fixed-purpose Cloudflare Worker under an owner-controlled account and store `EDGE_BEARER_TOKEN`, `ZDH_RELAY_URL`, and `ZDH_RELAY_HMAC_SECRET` only in encrypted Worker secrets.
6. Dispatch with the exact current source SHA and `RUN`. Verify the provider receipt and ledger readback.
7. To revoke, disable the Enki repository runner, stop its owner-controlled process, and revoke Cloudflare and Supabase credentials from their owner consoles.

## Proof standard

- Queued/pending is not running.
- A configured model is not an inference.
- Count actual inference only from successful local-provider receipts with provider request IDs and response hashes.
- Keep simulated results separately labelled and never count them as actual.
- Count Supabase rows only after exact readback.
- A Cloudflare HTTP 202 response is only dispatch acceptance, not proof of execution start.
- No public or private PR may be merged without Zachary's explicit approval for that specific PR.

## Zero-spend constraint

Do not enable paid runners, purchase services, download models, or provision paid resources. Missing resources are blockers, not permission to spend or weaken isolation.
