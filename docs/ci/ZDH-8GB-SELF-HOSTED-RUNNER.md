# ZDH 8GB self-hosted inference — private controller

## Ownership boundary

- Public application repository: `HeavenzFire/HeavenzFire` (stays public).
- Designated private runner-control repository: `HeavenzFire/HeavenzFire-runner-control`.
- The designated private repository currently returns 404 and cannot be created through the available GitHub actions in this session.
- Do not repurpose `HeavenzFire/Enki` or any other private repository unless Zachary explicitly designates it.
- Public implementation branch: `feat/owned-floor-runtime-sync-20261228`.
- ZDH runner registration must exist only at repository scope in the designated private controller, never in the public application repository.
- No runner registration, Cloudflare deployment, Supabase migration, or real inference has been verified.

## Workflow design

The public implementation branch contains `.github/runner-control-template/zdh-inference.yml`. Copy it to `.github/workflows/zdh-inference.yml` in the designated private repository after Zachary creates it as private and reviews the workflow.

The workflow:
- Requires the exact full SHA of `feat/owned-floor-runtime-sync-20261228` and rejects a moved branch.
- Requires manual confirmation input `RUN` and an owner-triggered dispatch.
- Uses private repository self-hosted labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`.
- Gives each dispatch a unique concurrency group; exactly one registered ZDH runner serializes actual execution.
- Checks 8GB-class RAM and at least 2048 MB free before checkout; it does not kill processes.
- Checks all named model entries against already-installed Ollama models; it does not download models.
- Runs regression tests before inference.
- Executes the sixteen named role brains sequentially with maximum parallelism one.
- Counts actual inference only when receipts include a named worker, provider, model, route, provider-issued request ID, and response SHA-256.
- Exports redacted receipts; secret values and model response text are excluded.
- Attempts Supabase sync only when owner-configured values are present, then verifies job and receipt readback.
- Does not deploy Cloudflare, apply SQL migrations, push commits, or merge branches.

## Owner setup and revocation

1. Zachary creates `HeavenzFire/HeavenzFire-runner-control` as a private repository. Keep the public application repository public.
2. Review the workflow. Merge it into the private controller's default branch only with explicit approval for that specific PR.
3. In the private controller's Settings → Actions → Runners, register exactly one ZDH repository-level runner with the labels listed above. Keep its process under Zachary's Windows account and owner-controlled session.
4. Configure `SUPABASE_URL` and `SUPABASE_OWNER_ID` as private-repository variables; configure `SUPABASE_SERVICE_ROLE_KEY` only as a private-repository secret. Do not print secret values.
5. Deploy the fixed-purpose Cloudflare Worker under an owner-controlled account and store `EDGE_BEARER_TOKEN`, `ZDH_RELAY_URL`, and `ZDH_RELAY_HMAC_SECRET` only in encrypted Worker secrets.
6. Dispatch with the exact current source SHA and `RUN`. Verify provider receipts and ledger readback.
7. To revoke, disable the private repository runner, stop its owner-controlled process, and revoke Cloudflare and Supabase credentials from their owner consoles.

## Proof standard

- Queued/pending is not running.
- A configured model is not an inference.
- Count actual inference only from successful local-provider receipts with the required named provider provenance.
- Keep simulated results separately labelled and never count them as actual.
- Count Supabase rows only after exact readback.
- A Cloudflare HTTP 202 response is only dispatch acceptance, not proof of execution start.
- No public or private PR may be merged without Zachary's explicit approval for that specific PR.

## Zero-spend constraint

Do not enable paid runners, purchase services, download models, or provision paid resources. Missing resources are blockers, not permission to spend or weaken isolation.
