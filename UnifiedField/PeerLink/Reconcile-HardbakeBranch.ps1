[CmdletBinding()]
param(
    [string]$RemoteBranch = 'hardbake/local-orchestrator-dots'
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$ExpectedBranch = 'hardbake/local-orchestrator-dots'
if ($RemoteBranch -ne $ExpectedBranch) { throw 'Only the authorized hardbake branch may be reconciled.' }

function Invoke-Git {
    param([string[]]$Arguments)
    $output = & git -C $RepoRoot @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) { throw ('git ' + ($Arguments -join ' ') + ' failed: ' + ($output -join [Environment]::NewLine)) }
    return $output
}

$branch = (Invoke-Git @('branch','--show-current') | Out-String).Trim()
if ($branch -ne $ExpectedBranch) { throw "Checkout must already be on $ExpectedBranch; found '$branch'." }
$staged = @(Invoke-Git @('diff','--cached','--name-only') | Where-Object { $_.Trim() })
if ($staged.Count) { throw 'Staged changes exist. Commit or inspect them before branch reconciliation.' }

$allowedTracked = @(
    'UnifiedField/PeerLink/README.md',
    'UnifiedField/PeerLink/Start-HeavenzFire-MCP.ps1',
    'UnifiedField/PeerLink/heavenzfire-mcp.cjs',
    'UnifiedField/PeerLink/heavenzfire-mcp.test.cjs',
    'UnifiedField/PeerLink/Reconcile-HardbakeBranch.ps1',
    'UnifiedField/Integration/unified-dispatch.cjs',
    'UnifiedField/Integration/unified-dispatch.test.cjs',
    'UnifiedField/Integration/unified-http-adapters.cjs',
    'UnifiedField/Integration/unified-http-adapters.test.cjs',
    'UnifiedField/Integration/UNIFIED-DISPATCH.md',
    'UnifiedField/QuantumLab/HeavenzFire-DigitalBrain-Server.cjs',
    'UnifiedField/QuantumLab/vision-abstain.cjs',
    'UnifiedField/QuantumLab/vision-abstain.test.cjs',
    'UnifiedField/QuantumLab/brain-state-store.cjs',
    'UnifiedField/QuantumLab/brain-state-store.test.cjs'
    '.github/workflows/peerlink.yml'
    'UnifiedField/Dots/dots-peerlink-worker.cjs',
    'UnifiedField/Dots/dots-peerlink-worker.test.cjs',
    'UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs',
    'UnifiedField/QuantumLab/sixteen-role-orchestrator.test.cjs',
    'UnifiedField/LocalOrchestrator/orchestrator.cjs',
    'UnifiedField/LocalOrchestrator/agent-manifest.json',
    'UnifiedField/LocalOrchestrator/orchestrator.test.cjs',
    'UnifiedField/LocalOrchestrator/README.md',
    'UnifiedField/Dots/README.md'
)
$changed = @(Invoke-Git @('diff','--name-only') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($path in $changed) {
    if ($path -notin $allowedTracked) {
        throw "Unrelated tracked change preserved; refusing reconciliation: $path"
    }
}

$remoteRef = "refs/remotes/origin/$ExpectedBranch"
Invoke-Git @('fetch','--no-tags','origin',"refs/heads/${ExpectedBranch}:$remoteRef") | Out-Null
$remoteHead = (Invoke-Git @('rev-parse',$remoteRef) | Out-String).Trim()

foreach ($path in $changed) {
    $localBlob = (Invoke-Git @('hash-object','--',$path) | Out-String).Trim()
    $remoteBlob = (Invoke-Git @('rev-parse',($remoteRef + ':' + $path)) | Out-String).Trim()
    if (-not $localBlob -or $localBlob -ne $remoteBlob) {
        throw "Tracked file differs from the fetched branch; refusing to discard or overwrite it: $path"
    }
}

if ($changed.Count) {
    Invoke-Git (@('restore','--source=HEAD','--worktree','--') + $changed) | Out-Null
}

$mergeBase = (Invoke-Git @('merge-base','HEAD',$remoteRef) | Out-String).Trim()
if (-not $mergeBase) { throw 'Local and remote branch histories have no common ancestor; no ref was changed.' }

try {
    Invoke-Git @('merge','--no-edit',$remoteRef) | Out-Null
} catch {
    & git -C $RepoRoot merge --abort 2>$null | Out-Null
    throw 'Branch histories diverged with conflicts. The attempted merge was aborted; untracked files were not touched.'
}

Invoke-Git @('push','origin',"HEAD:refs/heads/$ExpectedBranch") | Out-Null
$localHead = (Invoke-Git @('rev-parse','HEAD') | Out-String).Trim()
$remoteLine = (Invoke-Git @('ls-remote','--heads','origin',"refs/heads/$ExpectedBranch") | Out-String).Trim()
$remoteAfter = ($remoteLine -split '\s+')[0]
if (-not $localHead -or $localHead -ne $remoteAfter) {
    throw 'Post-push branch head verification did not match.'
}

$trackedStatus = @(Invoke-Git @('status','--porcelain','--untracked-files=no') | Where-Object { $_.Trim() })
$untracked = @(Invoke-Git @('ls-files','--others','--exclude-standard') | Where-Object { $_.Trim() })
if ($trackedStatus.Count) { throw 'Tracked changes remain after reconciliation; inspect before continuing.' }

[pscustomobject]@{
    Branch = $ExpectedBranch
    LocalHead = $localHead
    RemoteHead = $remoteAfter
    HeadsMatch = $true
    MergeBase = $mergeBase
    TrackedChangesRemaining = $trackedStatus.Count
    UntrackedFilesPreserved = $untracked.Count
    ForcePush = $false
    MainTouched = $false
} | ConvertTo-Json -Depth 3
