# ZDH 8GB Self-Hosted Runner — Zero-Capital Setup

## Operating contract

- Public application repository: HeavenzFire/HeavenzFire (stays public).
- Private runner-control repository: HeavenzFire/HeavenzFire-runner-control (must be created as private before runner registration).
- Branch: fix/hive-orchestrator-ready
- Host: ZDH, Windows x64, approximately 8 GB physical RAM.
- Exactly one registered runner instance.
- Custom labels: zdh-8gb, heavenzfire-inference.
- Standard GitHub labels are added automatically: self-hosted, Windows, X64.
- No matrix and no parallel role execution. The 16-role orchestrator runs with --execution-mode=deterministic --max-parallel=1 --max-tokens=128.
- All 16 role entries explicitly use qwen2.5:0.5b at the local Ollama loopback endpoint.
- No model pull/download occurs in the workflow.
- GitHub-hosted regression tests remain on ubuntu-latest; local ZDH inference is a separate lane.

## Private runner-control separation

Never register the ZDH self-hosted runner against the public application repository. Create a separate private repository named `HeavenzFire-runner-control` under the same owner. The connected GitHub tools in this session can read and write existing repositories but do not expose a repository-creation operation, so the private repository itself still requires Zach's one-time creation in GitHub.

The canonical workflow to install in that private repository is `.github/runner-control-template/zdh-inference.yml` in this branch. Copy it to `.github/workflows/zdh-inference.yml` in the new private repository. Manual dispatch requires the exact full SHA of the current public branch head; the workflow verifies the branch tip, checks out that commit detached, and verifies the checked-out SHA before any tests or inference. It derives the 16-role mapping from `ROLE_BRAINS`, gates on 2 GB free RAM, runs tests sequentially, and uploads redacted receipts to the private repository's Actions artifacts. It has no push or pull-request trigger.

The public application repository remains public and keeps its separate read-only hosted CI. Do not add a self-hosted runner to it. This separation materially reduces exposure but does not make a compromised owner account or compromised runner host harmless; use a dedicated standard Windows account and keep the runner revocable from the private control repository.

## One-time runner registration on ZDH

1. In GitHub, create `HeavenzFire/HeavenzFire-runner-control` with visibility **Private** (empty repository; no README or template required). Do not repurpose `HeavenzFire/Enki` or another existing private repository unless Zachary explicitly designates it as runner-control.
2. Open the new private repository → Settings → Actions → Runners → New self-hosted runner. Select Windows x64. Download the exact runner package GitHub presents and verify its displayed checksum.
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
    .\config.cmd --url 'https://github.com/HeavenzFire/HeavenzFire-runner-control' --token $RunnerToken --name 'ZDH' --labels 'zdh-8gb,heavenzfire-inference' --work '_work' --unattended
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

1. Confirm the ZDH runner shows Online in the private runner-control repository's Settings → Actions → Runners.
2. Check ZDH has at least 2 GB free RAM. If not, Zach manually reduces Chrome/memory pressure first.
3. In the private repository's Actions tab, select `ZDH 8GB sequential inference` and provide the exact current 40-character branch-head SHA as `project_sha`.
4. Let the public application's hosted PR validation workflows continue on GitHub-hosted runners concurrently. They do not consume ZDH RAM.
5. ZDH emits role start/pass/fail lines to the private control repo's Actions log. Redacted inference receipts and the per-role checkpoint journal are uploaded as private Actions artifacts.

The artifact contains role/worker IDs, model/route, timing, status, output byte counts, response hashes, and counts. It excludes prompts, model response text, credentials, and secret values. The runner token is never written to the artifact.

## What counts as proof

- A queued job is not executing.
- A RAM-gate failure is a deliberate block, not a test pass.
- A role configuration is not an inference.
- Only a successful actual-local-provider receipt counts as an actual inference.
- Injected/simulated test adapters are counted separately.
- The 16-role quality gate must pass; no ABSTAIN-to-green conversion is allowed.
- No runner step pushes commits. Repository permission remains contents: read; progress sync is through live Actions logs and the redacted evidence artifact.
