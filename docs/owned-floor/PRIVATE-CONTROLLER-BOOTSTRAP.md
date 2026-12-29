# Private runner-controller bootstrap

This repository is the public application repository. Do not register the ZDH self-hosted runner here.

## Current ownership boundary

The implementation branch contains a workflow template at `.github/runner-control-template/zdh-inference.yml`. The GitHub account inventory available during this change contained no private repository, so no private controller has been verified or configured. This document does not claim one exists.

The owner creates and controls the private controller repository. Keep it private, restrict write access to the owner, and register the ZDH runner only against that repository. Do not make the runner available to public-repository workflows.

## Owner-operated setup

1. Create a new private repository under the HeavenzFire owner account. Do not change the visibility of the public application repository.
2. Copy `.github/runner-control-template/zdh-inference.yml` from this branch into the private repository as `.github/workflows/zdh-inference.yml`.
3. In the private repository's Actions runner settings, add the ZDH machine as a repository-level self-hosted runner. Assign all labels used by the template: `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`. Do not add the runner to the public application repository or a broad organization runner group.
4. Keep the runner process under the owner's Windows account and owner-controlled service/session. The workflow's singleton concurrency group enforces one workflow job at a time; the local RAM admission check blocks rather than terminating other processes.
5. Add the Supabase URL and owner UUID as repository variables named `SUPABASE_URL` and `SUPABASE_OWNER_ID`. Add the service-role credential only as the private repository secret `SUPABASE_SERVICE_ROLE_KEY`. Never put secret values in workflow YAML, artifacts, logs, commits, or chat.
6. Apply the owned-floor Supabase migrations only after owner review in the intended Supabase project. The append-only migration changes database privileges; it is not applied by this repository workflow.
7. If using the Cloudflare relay, deploy the fixed-purpose worker from the reviewed branch under an owner-controlled Cloudflare account. Configure `EDGE_BEARER_TOKEN`, `ZDH_RELAY_URL`, and `ZDH_RELAY_HMAC_SECRET` as encrypted Worker secrets. The relay must be HTTPS, authenticate the HMAC, enforce idempotency, and return a provider-generated execution receipt. A 202/accepted response is not an inference receipt.
8. Run the private workflow manually with the exact full 40-character head SHA of `fix/hive-orchestrator-ready`, and type `RUN` in the confirmation input. Re-check that branch head immediately before dispatch; the workflow itself rejects a moved SHA.
9. Revoke access by disabling the private runner in repository settings and stopping its owner-controlled runner process. Revoke the Cloudflare token/HMAC and Supabase service-role key in their respective owner consoles when needed.

## Evidence rules

- A queued job is not an execution.
- A runner admission check is not an inference.
- A relay's HTTP 202 is not proof that ZDH started.
- Count only successful, provider-backed inference receipts with a provider request ID and response hash.
- Count only ledger rows verified by readback.
- Simulated or synthetic receipts remain separately labelled and never count as actual inference.
- Never merge an application PR or this branch to `main` without Zachary's explicit approval for that specific PR.

## Zero-spend and privacy boundary

Do not enable paid hosted runners, purchase services, download missing models, or provision paid resources. Use only already-installed local models and already-owned free-tier services. If a required resource is unavailable, stop and report the blocker instead of creating spend or weakening isolation.
