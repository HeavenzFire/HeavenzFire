# ZDH self-hosted runner — zero-capital branch validation

## Mandatory security gate

The repository is currently public. Do not register ZDH against this public repository. A self-hosted runner executes repository code on the host, and public fork pull requests must never reach this machine. The workflow enforces a private-repository gate and contains no pull_request trigger.

1. Zach must change HeavenzFire/HeavenzFire to Private in GitHub → Settings → General → Danger Zone → Change repository visibility. This is a Zach-operated setting change; this runbook does not change visibility.
2. Confirm GitHub shows the repository as Private.
3. Keep fork pull requests out of the self-hosted runner path. The workflow enforces private-repository status, same-repository PR origin, and exact branch fix/hive-orchestrator-ready.
4. ZDH workflows use contents: read, checkout persist-credentials: false, and no Actions secrets. Never add secret values to job output or artifacts.
5. Inspect the runner list before registering. Do not use --replace.

## Required labels

The Windows runner has GitHub's default labels plus two custom labels: zdh-8gb and heavenzfire-inference. Register with exactly the custom labels shown in the PowerShell command; GitHub supplies self-hosted, Windows, and X64 automatically.

The ZDH workflows require:

~~~yaml
runs-on: [self-hosted, Windows, X64, zdh-8gb, heavenzfire-inference]
~~~

The runner must reach GitHub Actions and local Ollama at http://127.0.0.1:11434. Node.js 22 is provisioned by the workflow. The workflow never downloads models.

## Register ZDH locally

1. Sign in to GitHub as a repository administrator.
2. Open HeavenzFire/HeavenzFire → Settings → Actions → Runners → New self-hosted runner → Windows → x64.
3. Follow GitHub's current download/extract instructions in an elevated PowerShell window. Use a dedicated folder such as C:\actions-runner-zdh, outside the Spirit Engine workspace.
4. Generate a one-time registration token immediately before registration. It expires. Never paste it into chat, a file, a script, or a log.
5. In the extracted runner folder, use this secure token prompt:

~~~powershell
Set-Location 'C:\actions-runner-zdh'
$secureToken = Read-Host 'One-time GitHub runner registration token' -AsSecureString
$runnerToken = [System.Net.NetworkCredential]::new('', $secureToken).Password
try {
    $configArgs = @('--unattended', '--url', 'https://github.com/HeavenzFire/HeavenzFire', '--token', $runnerToken, '--name', 'ZDH', '--labels', 'zdh,heavenzfire,zdh-8gb,heavenzfire-inference', '--work', '_work')
    & .\config.cmd @configArgs
    if ($LASTEXITCODE -ne 0) { throw 'Runner registration did not complete successfully.' }
}
finally {
    $runnerToken = $null
    $secureToken.Dispose()
}
~~~

The token is passed as a process argument briefly during configuration. Keep the machine single-user during registration and do not capture process command lines.

6. Install and start the runner service from an elevated PowerShell window:

~~~powershell
& .\svc.cmd install
if ($LASTEXITCODE -ne 0) { throw 'Runner service installation failed.' }
& .\svc.cmd start
if ($LASTEXITCODE -ne 0) { throw 'Runner service start failed.' }
~~~

Use the service account and service instructions provided by the current runner package. Prefer a dedicated least-privilege account. Do not grant the runner broad access to personal documents, credentials, or unrelated workspaces.

## Local preflight

Run on ZDH. These commands do not pull models or change the repository:

~~~powershell
$ErrorActionPreference = 'Stop'
$tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 10
$available = @($tags.models | ForEach-Object { [string]$_.name })
$required = @('qwen2.5:0.5b')
$missing = @($required | Where-Object { $_ -notin $available })
if ($missing.Count) { throw ('Missing local models: ' + ($missing -join ', ')) }
node --version
~~~

This is the exact model ID in UnifiedField/QuantumLab/agent-brain-registry.cjs. Missing models cause a preflight failure; the workflow does not silently substitute another model.

## Start and verify the exact-head run

After the repository is private and GitHub shows runner ZDH as Idle with all five labels:

1. Open Actions → Unified Field 16-role inference diagnostic (ZDH local).
2. Select branch fix/hive-orchestrator-ready.
3. Select Run workflow.
4. In the job details, verify the assigned runner is ZDH.

The ZDH Local Inference workflow accepts target-branch pushes and manual dispatches by the authorized GitHub actor, and only while the repository is private. The separate 16-role diagnostic is manual-dispatch only and has the same private/branch/actor gate. Neither has a pull_request trigger, so fork PRs cannot start ZDH work. Because the repository remains public, both ZDH jobs are intentionally ineligible. No visibility change is made by this branch.

## Sequential queue, RAM gate, and hosted/offline split

- Register exactly one ZDH runner with the labels above. That single runner is the cross-workflow concurrency=1 lock: GitHub queues matching jobs and the runner agent requests the next job after the current job exits. Do not register a second runner with these labels, use a matrix, or set max-parallel above 1.
- Both ZDH workflows check the private-repository gate before the job is eligible. Public-repository execution is deliberately disabled; the current public repository continues using GitHub-hosted workflows only. Do not bypass this guard.
- The first job step measures total and free physical RAM before checkout, Node setup, model preflight, or inference. It requires an approximately 8GB-class host (6-10GB measured total) and at least 2048MB free. It never terminates Chrome or any process. If the gate fails, the job exits quickly and the runner can claim the next queued job.
- `Unified Field Local Orchestrator` remains the online/hosted regression lane on `ubuntu-latest`; it can run while a private-repository ZDH lane runs on ZDH. On the current public repository, only the hosted lane is eligible.
- GitHub's scheduler/runner poll interval is outside this workflow's control. The one-runner queue provides automatic next-job pickup, but cannot promise zero seconds of scheduler idle time.
- The ZDH lane runs the sixteen-role DAG sequentially (`--max-parallel=1`), uses the small local `qwen2.5:0.5b` model only, and never downloads models or invokes paid APIs.

## Evidence and acceptance rules

- Syntax and regression tests run before model execution.
- The runner uses the checked-in ROLE_BRAINS map directly. The workflow deliberately does not set HF_UNIFIED_FIELD_ROLE_MODELS.
- Each role has a stable worker ID, exact model, provider, loopback endpoint, and /v1/chat/completions route.
- The workflow checks local model presence but does not download models or call paid APIs.
- The report contains exact run ID, per-worker receipts, actual successful local-provider count, failed invocation count, timestamps, and response digests.
- Only successful receipts marked actual-local-provider count as inferences. Test mocks and configured routes count as zero.
- A failed role or quality gate remains failed. There is no ABSTAIN-to-green conversion and no skipped or softened test.
- Evidence artifact retention is one day to minimize storage. Longer-lived local reports remain under UnifiedField/QuantumLab/reports/.
- This Windows runner handles the ZDH-local 16-role path. It does not impersonate Linux or macOS. Those jobs still need compatible free hosted capacity or separate self-hosted runners.

## Operator security

- Use a dedicated least-privilege Windows account for the runner service.
- Keep the runner folder separate from personal documents, credentials, and Spirit Engine workspaces.
- Keep Ollama bound to loopback for this workflow.
- Do not add secrets to this job. Never print environment dumps, runner tokens, authorization headers, or credential-bearing URLs.
- Keep Windows Defender and normal OS updates enabled.
- Pause the runner service for maintenance. Decommission only through GitHub runner settings and the local config.cmd remove flow when Zach explicitly decides to do so.
