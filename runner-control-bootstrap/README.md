# Private ZDH runner-control bootstrap

This folder is a copy-ready template for a separate private repository. It does
not change the visibility of `HeavenzFire/HeavenzFire`.

## Target repository

Create an empty private repository named:

`HeavenzFire/heavenzfire-runner-control`

The connected GitHub controls available to this workspace can read repositories
and commit files to an existing branch, but do not expose a repository-creation
operation. Therefore the empty private repository must be created by Zachary in
GitHub's New repository UI. Choose **Private**, do not initialize with a README,
license, or .gitignore. No paid features are required.

## Copy these files

Copy this workflow from the public PR branch into the private repository at the
root path shown:

- Source: `runner-control-bootstrap/.github/workflows/zdh-local-inference.yml`
- Destination: `.github/workflows/zdh-local-inference.yml`

This workflow is deliberately manual-dispatch only. Each run requires:
1. The exact current 40-character head SHA of public
   `HeavenzFire/HeavenzFire` branch `fix/hive-orchestrator-ready`.
2. The operator to type `RUN` into the confirmation input.

It fetches only that branch's current head and refuses to run if the supplied
SHA does not exactly match. It never checks out a PR merge ref, arbitrary fork,
or caller-supplied URL. The workflow performs no git push or commit to either
repository. Its redacted evidence is uploaded as a private-repository Actions
artifact.

## Register the one ZDH runner

In the private repository, open Settings → Actions → Runners → New self-hosted
runner → Windows → x64. Install the official runner package in a dedicated
folder such as `C:\\actions-runner-zdh`, outside personal documents and the
Spirit Engine workspace.

Register exactly one runner named `ZDH` with custom labels:

- `zdh-8gb`
- `heavenzfire-inference`

GitHub supplies `self-hosted`, `Windows`, and `X64` automatically. Do not
register a second runner with these labels and do not use `--replace`.

Use a dedicated least-privilege Windows service account. Do not grant access to
unrelated user files or credentials. Keep Ollama on loopback
`http://127.0.0.1:11434`.

## Execution contract

- One registered runner serializes every matching job across this private repo.
- Role inference is sequential: `--max-parallel=1`.
- RAM admission requires a 6–10 GB detected host and at least 2,048 MB free.
  The gate runs before checkout and model work. It never kills Chrome or any
  process.
- Only the preinstalled `qwen2.5:0.5b` model is accepted. No model download,
  paid API, Copilot, or cloud inference occurs.
- Syntax and full role/Hive/worker regression suites must pass before inference.
- Successful provider receipts are counted only when marked actual and backed
  by provider evidence. Configured role identities, mocks, and queued jobs count
  as zero.
- Artifacts are retained for 14 days in the private control repository. Local
  checkpoint files remain the detailed per-role journal.
- GitHub's scheduler and runner polling interval are not deterministic; the
  single runner provides automatic next-job pickup, not a zero-second SLA.

## Revocation and ownership

Zachary can pause or remove the runner service from the private repository's
runner settings and can revoke the runner registration there. The workflow
contains no runner token, API key, Supabase key, Cloudflare secret, or other
credential. Do not paste registration tokens into chat or commit them.

## Not yet connected

This bootstrap does not create or configure Cloudflare resources, DNS, Supabase
projects, database credentials, or a sync service. The Cloudflare edge contract
and Supabase schema migration in the public source repository are design/test
artifacts only. Connect the Supabase app and separately authorize project
selection and migration application before any remote database changes.
