# Private ZDH runner-control template

This directory is a **public, secret-free template only**. It is not an active
runner controller and cannot execute on ZDH from this repository.

## Instantiate in the private control repository

1. Create `HeavenzFire/HeavenzFire-Runner-Control` with **Private** visibility.
2. Add the connected GitHub integration to that private repository.
3. Create branch `runner-control`.
4. Copy `zdh-dispatch.yml` to
   `.github/workflows/zdh-dispatch.yml` in the private repository.
5. Copy `runner-policy.json` to `policy/runner-policy.json`.
6. Register exactly one ZDH self-hosted runner on the private repository using
   GitHub's one-time registration token. Do not paste that token into chat,
   source, or logs. Use the six labels in the policy.
7. Confirm the runner appears online in the private repository's Actions
   settings. Revocation is through that repository's runner settings and the
   local runner service; Zachary retains owner control.
8. If the Supabase migration has been applied, add private repository secrets
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_OWNER_ID`.
   The sync script writes jobs and append-only receipts, then reads them back
   and verifies receipt hashes. Without all three secrets it reports a safe
   skip; it never prints secret values.

## Execution contract

- Fast-switch semantics are deliberately bounded: `offline` means local Ollama inference with no cloud ledger write; `hybrid` means the same local inference plus optional Supabase evidence mirroring. This template does not silently switch to a paid/API model. `online` model inference is not wired and remains blocked until an explicitly authenticated, owner-approved provider adapter is implemented. No work is held in a queue waiting for a model seat; one admitted local run proceeds sequentially or fails closed.

- Manual dispatch only; actor and private-repository checks fail closed.
- The supplied full SHA must equal the current authorized public branch tip.
- Only that exact public commit is checked out, with checkout credentials
  persistence disabled and submodules disabled.
- One runner, workflow concurrency one, no cancellation of an active run.
- The RAM gate requires an 8GB-class host and at least 2048MB free. It never
  kills processes.
- Ollama must already expose `qwen2.5:0.5b`. The run is sequential:
  `--max-parallel=1`.
- Sixteen role identities are named worker brains sharing one configured
  inference model. Count successful provider receipts per actual invocation;
  do not describe them as sixteen separately loaded model instances.
- GitHub run artifacts are evidence transport, not proof of a Supabase write.
  The optional sync is idempotent by run ID, appends receipts, and verifies
  readback count and hashes. A Supabase result is proven only when the script
  emits `SUPABASE_SYNC_READBACK_OK`.
- Actual provider receipts remain zero until the local provider returns a
  successful response and the report records its provider request evidence.

## Integration boundaries

- The public Cloudflare contract currently permits authenticated read-only
  status/job lookups and intentionally rejects dispatch until an authenticated
  private-to-ZDH bridge can acknowledge that execution has actually started.
  A GitHub workflow-dispatch 204 response alone is not a running inference.
- The Supabase migration is a schema contract only. It is not applied to a
  live project. A future sync must insert the job and append-only receipts,
  then read them back by owner/job/sequence and verify receipt hashes. Keep the
  service-role key in private repository secrets only; never put it in this
  repository or in logs.
- No deployment, cloud account mutation, billing action, external contact,
  automatic PR, or main-branch write is performed by this template.
