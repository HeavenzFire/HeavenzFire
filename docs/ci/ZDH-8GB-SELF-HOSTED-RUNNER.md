# ZDH 8GB Self-Hosted Runner — Zero-Capital Setup

## Operating contract

- Repository: HeavenzFire/HeavenzFire
- Branch: fix/hive-orchestrator-ready
- Host: ZDH, Windows x64, approximately 8 GB physical RAM.
- Exactly one registered runner instance.
- Custom labels: zdh-8gb, heavenzfire-inference.
- Standard GitHub labels are added automatically: self-hosted, Windows, X64.
- No matrix and no parallel role execution. The 16-role orchestrator runs with --execution-mode=deterministic --max-parallel=1 --max-tokens=128.
- All 16 role entries explicitly use qwen2.5:0.5b at the local Ollama loopback endpoint.
- No model pull/download occurs in the workflow.
- GitHub-hosted regression tests remain on ubuntu-latest; local ZDH inference is a separate lane.

## Public-repository safety mode

The repository is currently public. The ZDH entry workflow is the existing .github/workflows/unified-field-role-execution.yml, which already exists on the default branch with workflow_dispatch. Its branch version is dispatch-only, checks the selected branch is exactly fix/hive-orchestrator-ready, and checks the dispatch actor is HeavenzFire.

There is no push or pull_request trigger in the ZDH branch workflow. Fork PRs and ordinary PRs therefore do not dispatch ZDH work. The workflow has read-only repository permissions and checkout credential persistence is disabled.

This is a mitigation, not a guarantee of safety for a public repository. A compromised owner account can still dispatch code from the trusted branch. Restrict write access to the trusted branch and keep the runner account unprivileged. Branch protection was not independently verified in this work.

## One-time runner registration on ZDH

1. In GitHub, open HeavenzFire/HeavenzFire → Settings → Actions → Runners → New self-hosted runner.
2. Select Windows x64. Download the exact runner package GitHub presents and verify its displayed checksum.
3. Create a dedicated standard Windows account for the runner. Do not run the runner as Administrator. Give that account access only to its runner directory/workspace and the local Ollama loopback service.
4. Extract the downloaded package into C:\actions-runner-zdh.
5. Generate the one-time registration token in GitHub immediately before configuration. It expires; do not put it in a script, repository file, chat, or log.
6. Run the following locally in PowerShell. Replace only the archive filename with the exact file GitHub downloaded.

~~~powershell
$ErrorActionPreference = 'Stop'

$RunnerDir = 'C:\actions-runner-zdh'
$RunnerArchive = Join-Path $env:USERPROFILE 'Downloads\<exact-GitHub-runner-package>.zip'

New-Item -ItemType Directory -Force -Path $RunnerDir | Out-Null
Expand-Archive -LiteralPath $RunnerArchive -DestinationPath $RunnerDir -Force
Set-Location $RunnerDir

$SecureToken = Read-Host 'Paste the one-time GitHub runner registration token' -AsSecureString
$TokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureToken)
$RunnerToken = $null

try {
    $RunnerToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($TokenPointer)
    .\config.cmd --url 'https://github.com/HeavenzFire/HeavenzFire' --token $RunnerToken --name 'ZDH' --labels 'zdh-8gb,heavenzfire-inference' --work '_work' --unattended
}
finally {
    if ($TokenPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($TokenPointer)
    }
    $RunnerToken = $null
    if ($SecureToken) { $SecureToken.Dispose() }
}

# Keep this foreground runner process open. One runner process accepts one job at a time.
.\run.cmd
~~~

Do not register a second runner with these labels. Do not start a second copy of run.cmd. The single runner process is the concurrency-one control; GitHub automatically offers it the next matching queued job after the current job completes.

## RAM and inference admission

The workflow checks physical RAM before checkout, Node setup, tests, or model inference:

- Total visible RAM must be between 6,144 MB and 10,240 MB (8 GB-class host check).
- Free physical RAM must be at least 2,048 MB.
- If either check fails, the job fails immediately and releases the runner. It does not wait while holding the runner slot and does not kill Chrome or any other process.
- Zach handles Chrome relief manually. No process management is performed by the workflow.
- The workflow checks that Ollama is already serving on 127.0.0.1:11434 and that qwen2.5:0.5b is already installed. It does not download models.

## Start the hybrid online/offline run

1. Confirm the ZDH runner shows Online in Settings → Actions → Runners.
2. Check ZDH has at least 2 GB free RAM. If not, Zach manually reduces Chrome/memory pressure first.
3. In Actions, select Unified Field 16-role inference diagnostic (ABSTAIN allowed).
4. Select Run workflow, choose branch fix/hive-orchestrator-ready, and dispatch as the HeavenzFire owner account.
5. Let the hosted PR validation workflows continue on GitHub-hosted runners at the same time. They do not consume ZDH RAM.
6. ZDH emits role start/pass/fail lines to the GitHub Actions log as each role runs. The orchestrator also fsyncs its hash-chained checkpoint journal locally. At completion or failure, the workflow uploads redacted inference receipts and the per-role checkpoint journal as an artifact.

The artifact contains role/worker IDs, model/route, timing, status, output byte counts, response hashes, and counts. It excludes prompts, model response text, credentials, and secret values. The runner token is never written to the artifact.

## What counts as proof

- A queued job is not executing.
- A RAM-gate failure is a deliberate block, not a test pass.
- A role configuration is not an inference.
- Only a successful actual-local-provider receipt counts as an actual inference.
- Injected/simulated test adapters are counted separately.
- The 16-role quality gate must pass; no ABSTAIN-to-green conversion is allowed.
- No runner step pushes commits. Repository permission remains contents: read; progress sync is through live Actions logs and the redacted evidence artifact.
