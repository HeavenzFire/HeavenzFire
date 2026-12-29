# Private ZDH runner-control bootstrap

The application repository `HeavenzFire/HeavenzFire` remains public.

## Required private repository

Zachary must create `HeavenzFire/HeavenzFire-runner-control` as a private repository. GitHub currently returns 404 for this target, and the connected GitHub actions do not expose repository creation.

Do not repurpose `HeavenzFire/Enki` or any other existing private repository unless Zachary explicitly designates it. A branch-only preparation branch exists in Enki from an earlier mistaken assumption; it is not the designated controller and must not be activated or used.

## Canonical workflow

Copy `.github/runner-control-template/zdh-inference.yml` from the public application branch `feat/owned-floor-runtime-sync-20261228` into the new private repository as `.github/workflows/zdh-inference.yml`.

The workflow requires the exact full SHA of the current owned-floor feature branch and typed `RUN` confirmation. It checks the branch tip before detached checkout, checks 8GB-class RAM and at least 2048 MB free, verifies installed models, runs tests, then executes named role brains sequentially. A single repository-level ZDH runner enforces concurrency one; each dispatch receives a unique concurrency group so GitHub does not replace pending dispatches.

## Runner and access boundary

Register exactly one runner at repository scope in the private controller, with labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`. Never register it to the public application repository or a broad organization runner group. Keep the process under Zachary's Windows account. No hidden service, tunnel, or alternate account is authorized.

## Evidence and integrations

- Actual inference counts require a successful local-provider receipt with named worker, provider, model, route, provider-issued request ID, and response SHA-256.
- Simulated calls and queued jobs count as zero actual inference.
- Supabase ledger writes count only after exact job and receipt readback. Configure secrets only in the private repository after owner review; no secret values belong in source or logs.
- Cloudflare edge deployment is separate and owner-controlled. HTTP 202 is not proof that inference started.
- No SQL migration is applied by this workflow.
- No model download, paid API, Copilot, or paid runner is allowed.

## Revocation

Zachary can disable the private repository runner, stop the owner-controlled runner process, and revoke Cloudflare and Supabase credentials from their respective owner consoles.
