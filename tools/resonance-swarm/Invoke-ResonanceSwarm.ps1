[CmdletBinding()]
param([string]$Task, [string]$EvidenceFile, [switch]$PublishBranch, [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\')).Path)
$ErrorActionPreference = 'Stop'
$Model = 'qwen2.5:3b'
$Ollama = 'http://127.0.0.1:11434'
$ControlPlane = 'http://127.0.0.1:8765'
$Script = Join-Path $PSScriptRoot 'swarm-orchestrator.mjs'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\ResonanceSwarm'
New-Item -ItemType Directory -Force -Path $State | Out-Null
$env:HF_SWARM_MODEL = $Model
$env:HF_OLLAMA_URL = $Ollama
$env:HF_CONTROL_PLANE_URL = $ControlPlane
$env:HF_SWARM_STATE_DIR = $State
if ($EvidenceFile) { if (-not (Test-Path -LiteralPath $EvidenceFile -PathType Leaf)) { throw 'EvidenceFile not found.' }; $env:HF_SWARM_CAPTURE_FILE = (Resolve-Path -LiteralPath $EvidenceFile).Path } else { Remove-Item Env:HF_SWARM_CAPTURE_FILE -ErrorAction SilentlyContinue }
function Test-Loopback([string]$Uri, [hashtable]$Headers = @{}) {
  try { $v = Invoke-RestMethod -Uri $Uri -Headers $Headers -TimeoutSec 3; return @{reachable=$true; response=($v | ConvertTo-Json -Depth 5 -Compress)} }
  catch { return @{reachable=$false; error=$_.Exception.Message} }
}
$ollamaHealth = Test-Loopback "$Ollama/api/tags"
if (-not $ollamaHealth.reachable) { throw "Local Ollama unavailable at $Ollama" }
$models = (Invoke-RestMethod -Uri "$Ollama/api/tags" -TimeoutSec 5).models.name
if ($models -notcontains $Model) { throw "Required model $Model is not installed; no silent fallback." }
$localToken = [Environment]::GetEnvironmentVariable('HF_LOCAL_TOKEN', 'User')
if ($localToken) { $controlHealth = Test-Loopback "$ControlPlane/health" @{Authorization=("Bearer " + $localToken)} } else { $controlHealth = @{reachable=$false; error='HF_LOCAL_TOKEN is not configured in User environment'} }
$localToken = $null
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$available = [int64]$os.FreePhysicalMemory * 1KB
$slotBudget = [int][math]::Floor([math]::Max(0, $available - 768MB) / 2.35GB)
$slots = [int][math]::Min(12, [math]::Max(0, [math]::Min([int]$cs.NumberOfLogicalProcessors - 1, $slotBudget)))
$repo = (Resolve-Path $RepoRoot).Path
$branch = (git -C $repo branch --show-current).Trim()
if ($LASTEXITCODE -ne 0 -or -not $branch) { throw 'Could not establish Git branch.' }
if ($branch -eq 'main' -or $branch -eq 'master') { throw "Refusing Git writes on protected branch $branch." }
$head = (git -C $repo rev-parse HEAD).Trim()
$remote = git -C $repo remote get-url origin 2>$null
if ($LASTEXITCODE -ne 0 -or -not $remote) { throw 'Git origin missing.' }
git -C $repo fetch origin ('refs/heads/' + $branch + ':refs/remotes/origin/' + $branch)
if ($LASTEXITCODE -ne 0) { throw 'Git fetch failed; refusing publish.' }
$remoteHead = (git -C $repo rev-parse "origin/$branch" 2>$null).Trim()
if ($LASTEXITCODE -ne 0 -or -not $remoteHead) { throw "Remote branch origin/$branch unavailable." }
$counts = (git -C $repo rev-list --left-right --count "origin/$branch...HEAD").Trim()
if ($LASTEXITCODE -ne 0) { throw 'Git divergence check failed.' }
$parts = $counts -split '\s+'
if ($parts.Count -ne 2 -or [int]$parts[0] -gt 0) { throw 'Local branch is behind remote; reconcile before sync.' }
if ($PublishBranch) {
  git -C $repo push -u origin $branch
  if ($LASTEXITCODE -ne 0) { throw 'Branch-only push failed.' }
}
$report = [ordered]@{device=$env:COMPUTERNAME; branch=$branch; head=$head; remoteHead=$remoteHead;
  branchAhead=[int]$parts[1]; inferenceConcurrency=$slots; logicalProcessors=$cs.NumberOfLogicalProcessors;
  availableMemoryBytes=$available; model=$Model; ollama=$ollamaHealth; controlPlane=$controlHealth; publishedBranch=[bool]$PublishBranch}
$report | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath (Join-Path $State 'bridge-status.json') -Encoding utf8
$report | ConvertTo-Json -Depth 7
if ($Task) { $env:HF_SWARM_TASK = $Task; & node $Script; exit $LASTEXITCODE }
& node $Script
exit $LASTEXITCODE