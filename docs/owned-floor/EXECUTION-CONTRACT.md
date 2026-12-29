# Owned floor execution contract

This public repository stores application code and declarative contracts only. A separately owned private GitHub repository controls the sole ZDH runner. The runner is never attached to this public repository.

## Ownership and revocation

- Owner controls private repository membership, runner registration, workflow dispatch, Cloudflare secrets/routes, and Supabase credentials.
- Remove the self-hosted runner in private repository Settings to revoke GitHub-triggered host access.
- Disable the Cloudflare route and revoke its bearer/HMAC secrets independently.
- Revoke the Supabase service credential independently.
- No workflow provisions infrastructure, creates repositories, registers runners, deploys cloud code, or applies migrations.

## Execution and evidence

- Exactly one Windows x64 ZDH runner; concurrency capacity one.
- RAM admission: 6–10 GiB total and at least 2048 MiB free. A blocked admission never kills processes.
- Verify the exact 40-character source SHA before running application code.
- Verify that configured local Ollama models are already installed; never pull a model automatically.
- Run named role brains sequentially. A brain mapping is configuration, not an inference.
- Count only a successful, real provider call with provider/model identity, timestamps, response digest, and provider request evidence. Mark fixtures and stubs `simulated`.
- Persist locally first; upload redacted GitHub artifact; mirror to Supabase with idempotency and readback. Do not mark sync complete until the readback matches.

## Cloudflare dispatch contract

The edge endpoint accepts only an authenticated, bounded `inference` operation with a pinned source SHA and idempotency key. It must not accept arbitrary shell commands, tools, URLs, or repository refs. It must distinguish `accepted` from `executionStarted`; an edge 202 is not proof of execution.

## Cloud ledger

Supabase is a mirror, not a scheduler or source of truth. Keep RLS enabled, owner-scope authenticated reads, and keep write credentials server-side. Job and receipt rows are append-only after their idempotent insert. Do not apply the migration without explicit owner authorization.

## Cost and quota

Use existing local models, GitHub free-tier capability, and existing Cloudflare/Supabase free-tier resources only. No paid inference, Copilot, usage-limit evasion, or automatic upgrades. Quotas remain provider-enforced; local inference reduces reliance on hosted inference but does not erase third-party limits.
