# Private runner-controller bootstrap

The public application repository is `HeavenzFire/HeavenzFire` and remains public. Never register the ZDH self-hosted runner against it.

## Designated private controller target

- Required repository name: `HeavenzFire/HeavenzFire-runner-control`.
- Current lookup: GitHub returned 404; repository creation is not available through the connected GitHub actions in this session.
- The existing private repository `HeavenzFire/Enki` is **not designated** as runner-control. Do not use or activate it unless Zachary explicitly designates it.
- Public branch template: `.github/runner-control-template/zdh-inference.yml`.
- No runner registration, secret configuration, Cloudflare deployment, Supabase migration, or inference execution has been performed.

## Owner-operated activation

1. Zachary creates `HeavenzFire/HeavenzFire-runner-control` as a private repository. Keep the application repository public.
2. Copy `.github/runner-control-template/zdh-inference.yml` from this branch into the new private repository as `.github/workflows/zdh-inference.yml`.
3. Review the workflow and merge it into the private controller's default branch only with Zachary's explicit approval for that specific PR. Do not merge this public application branch or any application PR without its own explicit approval.
4. In the private controller's Actions runner settings, register ZDH as a repository-level self-hosted runner. Assign labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`. Never register it to the public application repository or a broad organization runner group.
5. Keep the runner under Zachary's Windows account and owner-controlled service/session. The workflow uses a unique concurrency group per dispatch so requests are not silently replaced; the single registered runner serializes execution. RAM admission blocks rather than terminating processes.
6. Add `SUPABASE_URL` and `SUPABASE_OWNER_ID` as private-repository variables. Add `SUPABASE_SERVICE_ROLE_KEY` only as a private-repository secret. Never put secret values in workflow YAML, artifacts, logs, commits, or chat.
7. Apply the owned-floor Supabase migrations only after owner review in the intended project. The workflow does not apply migrations.
8. Deploy the fixed-purpose Cloudflare Worker separately under an owner-controlled account. Configure `EDGE_BEARER_TOKEN`, `ZDH_RELAY_URL`, and `ZDH_RELAY_HMAC_SECRET` as encrypted Worker secrets. Use HTTPS and verify the relay's provider-generated receipt. HTTP 202 alone is not proof of inference.
9. Dispatch with the exact current 40-character head SHA of `feat/owned-floor-runtime-sync-20261228`, and type `RUN`. The workflow checks out that branch and rejects a moved SHA.
10. Revoke access by disabling the private repository runner and stopping its owner-controlled process. Revoke Cloudflare and Supabase credentials in their respective owner consoles when needed.

## Evidence rules

- Queued and pending jobs are not execution.
- RAM admission and model presence are not inference.
- A relay's HTTP 202 is not proof that ZDH started.
- Count only successful provider-backed receipts with a named worker, provider, model, route, provider request ID, and response SHA-256 as actual inference.
- Count ledger writes only after exact readback.
- Keep simulated receipts separate; never count them as actual.
- Never merge a public application PR or a private controller PR without Zachary's explicit approval for that specific PR.

## Zero-spend and privacy boundary

Do not enable paid hosted runners, purchase services, download missing models, or provision paid resources. Use only already-installed local models and already-owned free-tier services. If a required resource is unavailable, stop and report the blocker instead of creating spend or weakening isolation.
