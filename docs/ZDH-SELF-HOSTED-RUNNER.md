# ZDH private runner-control — zero-capital execution

## Architecture and safety boundary

- `HeavenzFire/HeavenzFire` remains **public**. Do not change its visibility.
- ZDH is registered only to the separate private repository
  `HeavenzFire/heavenzfire-runner-control`.
- The private control repository owns the workflow and runner registration.
  Its workflow fetches only the exact current head of public branch
  `fix/hive-orchestrator-ready`, and only when Zachary manually dispatches
  with the matching full SHA and types `RUN`.
- Public push and pull-request events never execute on ZDH. No public-repo
  workflow is permitted to reach the self-hosted runner.
- The private control workflow has contents:read only, no Actions secrets,
  no persisted checkout credentials, and no git push/commit. It uploads
  redacted evidence as a private-repository Actions artifact.
- Never register ZDH against the public source repository.

## One required repository-creation step

Create an empty **private** repository named
`HeavenzFire/heavenzfire-runner-control` in GitHub's New repository UI.
Do not initialize it with files. The available GitHub connection can manage
files in existing repositories but does not expose repository creation.

Copy this template from the public PR branch into the private repository:

- Source: `runner-control-bootstrap/.github/workflows/zdh-local-inference.yml`
- Destination: `.github/workflows/zdh-local-inference.yml`

The companion setup notes are in
`runner-control-bootstrap/README.md`. No secrets or tokens are included in
either file.

## Register exactly one ZDH runner

In `HeavenzFire/heavenzfire-runner-control`, open Settings → Actions →
Runners → New self-hosted runner → Windows → x64. Follow GitHub's current
download/extract instructions in an elevated PowerShell window. Use a
dedicated folder such as `C:\\actions-runner-zdh`, outside the Spirit Engine
workspace and personal documents.

Register only these two custom labels:

- `zdh-8gb`
- `heavenzfire-inference`

GitHub automatically supplies `self-hosted`, `Windows`, and `X64`.
The workflow requires all five labels:

```yaml
runs-on: [self-hosted, Windows, X64, zdh-8gb, heavenzfire-inference]
```

Inspect the runner inventory before registration. Do not use `--replace` and
do not register a second runner with the same labels.

In the extracted runner folder, use the secure token prompt below. Generate
the one-time registration token immediately before use; never paste it into
chat, a file, or a log.

```powershell
Set-Location 'C:\\actions-runner-zdh'
$secureToken = Read-Host 'One-time GitHub runner registration token' -AsSecureString
$runnerToken = [System.Net.NetworkCredential]::new('', $secureToken).Password
try {
    $configArgs = @('--unattended', '--url', 'https://github.com/HeavenzFire/heavenzfire-runner-control', '--token', $runnerToken, '--name', 'ZDH', '--labels', 'zdh-8gb,heavenzfire-inference', '--work', '_work')
    & .\\config.cmd @configArgs
    if ($LASTEXITCODE -ne 0) { throw 'Runner registration did not complete successfully.' }
}
finally {
    $runnerToken = $null
    $secureToken.Dispose()
}
& .\\svc.cmd install
if ($LASTEXITCODE -ne 0) { throw 'Runner service installation failed.' }
& .\\svc.cmd start
if ($LASTEXITCODE -ne 0) { throw 'Runner service start failed.' }
```

Use a dedicated least-privilege Windows service account. Do not grant the
runner access to unrelated documents, credentials, or workspaces.

## Local model preflight

Run on ZDH. These commands do not download models or change the repository:

```powershell
$ErrorActionPreference = 'Stop'
$tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 10
$available = @($tags.models | ForEach-Object { [string]$_.name })
if ('qwen2.5:0.5b' -notin $available) { throw 'Required local model qwen2.5:0.5b is not installed.' }
Invoke-RestMethod -Uri 'http://127.0.0.1:11434/v1/models' -TimeoutSec 10 | Out-Null
node --version
```

Keep Ollama bound to loopback `127.0.0.1:11434`. No model download or paid
inference provider is used.

## Dispatch one exact source revision

After the private repo contains the workflow and GitHub shows runner ZDH as
Idle with all five labels:

1. Read the latest head SHA of PR #436 on
   `fix/hive-orchestrator-ready`.
2. In the private control repository, open Actions → ZDH Private Runner
   Control (8GB, sequential) → Run workflow.
3. Supply that exact 40-character source SHA.
4. Type `RUN` in the confirmation input and dispatch.
5. Verify the job details identify runner `ZDH`, the checked-out source SHA
   matches exactly, and the RAM admission gate passes.

The workflow rejects a stale SHA if the public branch has moved. It does not
accept a caller-supplied URL, arbitrary branch, fork PR, or PR merge ref.

## Sequential queue, RAM gate, and fast-switch behavior

- Register exactly one ZDH runner. Its agent claims the next eligible queued
  job after the current job exits; no matrix or parallel job is used.
- The first job step checks total physical RAM (6–10 GB) and at least 2,048 MB
  free before checkout, Node setup, model preflight, or inference.
- If free RAM is below 2,048 MB, the job exits without killing Chrome or any
  process. Zachary must relieve browser/memory pressure manually.
- The sixteen-role DAG uses the explicit `ROLE_BRAINS` registry and
  `qwen2.5:0.5b`, with `--max-parallel=1`, 128 output tokens, and a 60-second
  per-call timeout.
- Regression suites run before inference. A failed test or quality gate stays
  failed; no test is skipped or softened and no ABSTAIN-to-green conversion is
  permitted.
- GitHub controls runner polling and scheduling. One runner guarantees
  serialization and automatic next-job pickup, not a zero-second idle SLA.

## Evidence, sync, and ownership

- Local checkpoint journals are written during execution.
- Redacted receipt JSON and checkpoints upload to the private control
  repository as Actions artifacts after the run. No source branch is pushed.
- Only successful receipts classified as actual local provider calls count as
  inference. Role configuration, mocks, queued jobs, and simulated receipts
  count as zero.
- Artifacts are retained for 14 days. The ZDH local ledger remains the offline
  source of truth; cloud mirrors are optional and rebuildable.
- Zachary can pause or revoke the runner in the private repository's Settings
  → Actions → Runners and remove the local service. No hidden access is
  provisioned.

## Cloudflare and Supabase boundaries

The Cloudflare edge contract and Supabase migration in this public source
repository are design/test artifacts only. No Cloudflare account, DNS,
Worker deployment, secret, Supabase project, database migration, Auth policy,
or sync credential is configured by this runbook. Connect the Supabase app
before inspecting the target project; separately review and authorize any
remote migration. Local inference must continue when either cloud service is
unavailable.

## Non-goals

No Copilot, paid API, model download, paid runner, secret value, arbitrary
shell endpoint, remote dispatch endpoint, repository visibility change,
main merge, force-push, deletion, or test weakening.
