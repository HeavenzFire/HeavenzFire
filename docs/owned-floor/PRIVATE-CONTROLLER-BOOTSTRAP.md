# Private runner-controller bootstrap

The public application repository is `HeavenzFire/HeavenzFire` and remains public. Never register the ZDH self-hosted runner against it.

## Verified private controller

- Private repository: `HeavenzFire/Enki`.
- Visibility and access: GitHub confirmed private; owner connection has admin permission.
- Branch: `feat/zdh-runner-control-bootstrap-20261229`.
- Workflow: `.github/workflows/zdh-inference.yml`.
- Owner guide: `docs/PRIVATE-RUNNER-CONTROLLER.md`.
- No runner registration, secrets, Cloudflare deployment, Supabase migration, or inference execution has been performed.
- The workflow is branch-only and is not dispatchable until Zachary reviews and explicitly approves the specific PR that integrates it into Enki's default branch.

## Owner-operated activation

1. Review the private Enki branch and workflow. Keep Enki private.
2. Only after explicit approval for the specific PR, integrate the workflow into Enki's default branch. This does not authorize merging any public application PR.
3. In Enki's Actions runner settings, register ZDH as a repository-level self-hosted runner. Assign labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`. Never register it to the public application repository or a broad organization runner group.
4. Keep the runner under Zachary's Windows account and owner-controlled service/session. The workflow uses singleton concurrency and a RAM admission gate; it does not terminate other processes.
5. Add `SUPABASE_URL` and `SUPABASE_OWNER_ID` as private-repository variables. Add `SUPABASE_SERVICE_ROLE_KEY` only as a private-repository secret. Never put secret values in workflow YAML, artifacts, logs, commits, or chat.
6. Apply the owned-floor Supabase migrations only after owner review in the intended project. The workflow does not apply migrations.
7. Deploy the fixed-purpose Cloudflare Worker separately under an owner-controlled account. Configure `EDGE_BEARER_TOKEN`, `ZDH_RELAY_URL`, and `ZDH_RELAY_HMAC_SECRET` as encrypted Worker secrets. Use HTTPS and verify the relay's provider-generated receipt. HTTP 202 alone is not proof of inference.
8. Dispatch with the exact current 40-character head SHA of `feat/owned-floor-runtime-sync-20261228`, and type `RUN`. The workflow checks out that branch and rejects a moved SHA.
9. Revoke access by disabling the private repository runner and stopping its owner-controlled process. Revoke Cloudflare and Supabase credentials in their respective owner consoles when needed.

## Evidence rules

- Queued and pending jobs are not execution.
- RAM admission and model presence are not inference.
- A relay's HTTP 202 is not proof that ZDH started.
- Count only successful provider-backed receipts with a provider request ID and response hash as actual inference.
- Count ledger writes only after exact readback.
- Keep simulated receipts separate; never count them as actual.
- Never merge a public application PR or a private controller PR without Zachary's explicit approval for that specific PR.

## Zero-spend and privacy boundary

Do not enable paid hosted runners, purchase services, download missing models, or provision paid resources. Use only already-installed local models and already-owned free-tier services. If a required resource is unavailable, stop and report the blocker instead of creating spend or weakening isolation.
