# Private ZDH runner-control bootstrap

This directory documents the owner-operated setup for a separate private
runner-control repository. The application repository
`HeavenzFire/HeavenzFire` remains public.

## Target repository — owner action required

Create exactly this empty private repository:

`HeavenzFire/HeavenzFire-runner-control`

Do not repurpose `HeavenzFire/Enki` or any other existing private repository.
Only Zachary can explicitly designate an existing repository as runner-control.
The connected GitHub access currently returns 404 for the target repository
and does not expose a repository-creation operation. No private repository
has been created, renamed, or modified by this workflow.

## Install the canonical workflow

Copy this exact file from the public application's
`fix/hive-orchestrator-ready` branch:

- Source: `.github/runner-control-template/zdh-inference.yml`
- Destination in the new private repository:
  `.github/workflows/zdh-inference.yml`

Use this canonical template only; do not install the older
`runner-control-bootstrap/.github/workflows/zdh-local-inference.yml`
workflow. The canonical workflow is manual-dispatch only and requires the
exact full SHA of the current public branch head. It checks the requested SHA
against the fetched branch tip, checks out that exact commit detached, and
verifies it again before running tests or inference.

The workflow never pushes to the public application repository. It uploads
redacted evidence as an Actions artifact in the private control repository.

## Register one ZDH runner

In the new private repository, open Settings → Actions → Runners → New
self-hosted runner → Windows → x64. Install the official runner package in a
dedicated folder such as `C:\\actions-runner-zdh`, outside personal documents
and the Spirit Engine workspace.

Register exactly one runner named `ZDH` with custom labels:

- `zdh-8gb`
- `heavenzfire-inference`

GitHub supplies `self-hosted`, `Windows`, and `X64` automatically. Do not
register a second runner with these labels and do not use `--replace`.

Use a dedicated least-privilege Windows account. Do not grant access to
unrelated user files or credentials. Keep Ollama on loopback
`http://127.0.0.1:11434`. The runner must be visible and revocable by Zachary
in the private repository's runner settings. Do not use an undisclosed service,
tunnel, or alternate account to execute jobs.

## Execution contract

- One registered runner serializes matching jobs; role inference is sequential
  with `--max-parallel=1`.
- The RAM gate requires a 6–10 GB detected host and at least 2,048 MB free
  before checkout or model work. It never terminates processes.
- Only the preinstalled `qwen2.5:0.5b` model is accepted. No model download,
  paid API, Copilot, or cloud inference occurs.
- Syntax and full role/Hive/worker regression suites must pass before inference.
- Actual inference counts increase only for successful provider-backed receipts.
  Role configuration, mocks, simulations, and queued jobs count as zero.
- Redacted evidence artifacts are retained for 14 days in the private control
  repository. Do not put prompts, raw output, credentials, or secret values in
  receipts.
- GitHub scheduling and runner polling do not provide a zero-second SLA.
  One runner provides concurrency-one execution and automatic next-job pickup.

## Revocation and ownership

Zachary can pause or remove the runner service and revoke its registration from
the private repository's Settings → Actions → Runners. No runner token, API
key, Supabase key, Cloudflare secret, or other credential belongs in source,
chat, or logs. Generate the one-time registration token immediately before
configuration and keep it local.

## Not yet connected

This bootstrap does not create or configure Cloudflare resources, DNS,
Supabase projects, database credentials, or a sync service. The Cloudflare
edge contract and Supabase schema migration in the public source repository
are design/test artifacts only. Separately authorize project selection and
migration application before any remote database changes.
