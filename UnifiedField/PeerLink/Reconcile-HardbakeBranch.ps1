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
    if ($LASTEXITCODE -ne 0) {
        throw ('git ' + ($Arguments -join ' ') + ' failed: ' + ($output -join [Environment]::NewLine))
    }
    return $output
}

$branch = (Invoke-Git @('branch','--show-current') | Out-String).Trim()
if ($branch -ne $ExpectedBranch) { throw "Checkout must already be on $ExpectedBranch; found '$branch'." }

$remoteRef = "refs/remotes/origin/$ExpectedBranch"
Invoke-Git @('fetch','--no-tags','origin',('refs/heads/' + $ExpectedBranch + ':' + $remoteRef)) | Out-Null
$localHead = (Invoke-Git @('rev-parse','HEAD') | Out-String).Trim()
$remoteHead = (Invoke-Git @('rev-parse',$remoteRef) | Out-String).Trim()
$counts = ((Invoke-Git @('rev-list','--left-right','--count',"HEAD...$remoteRef") | Out-String).Trim() -split '\s+')
$ahead = [int]$counts[0]
$behind = [int]$counts[1]
$staged = @(Invoke-Git @('diff','--cached','--name-only') | Where-Object { $_.Trim() })
$trackedDirty = @(Invoke-Git @('status','--porcelain','--untracked-files=no') | Where-Object { $_.Trim() })
$untracked = @(Invoke-Git @('ls-files','--others','--exclude-standard') | Where-Object { $_.Trim() })

if ($ahead -eq 0 -and $behind -eq 0) {
    [pscustomobject]@{
        Branch = $ExpectedBranch; LocalHead = $localHead; RemoteHead = $remoteHead
        HeadsMatch = $true; Ahead = 0; Behind = 0; TrackedDirtyPreserved = $trackedDirty.Count
        StagedPreserved = $staged.Count; UntrackedPreserved = $untracked.Count
        Action = 'already_synchronized'; MainTouched = $false; ForcePush = $false
    } | ConvertTo-Json -Depth 3
    return
}

if ($ahead -eq 0 -and $behind -gt 0 -and ($trackedDirty.Count -gt 0 -or $staged.Count -gt 0 -or $untracked.Count -gt 0)) {
    [pscustomobject]@{
        Branch = $ExpectedBranch; LocalHead = $localHead; RemoteHead = $remoteHead
        HeadsMatch = $false; Ahead = $ahead; Behind = $behind
        TrackedDirtyPreserved = $trackedDirty.Count; StagedPreserved = $staged.Count
        UntrackedPreserved = $untracked.Count
        Action = 'remote_contains_local_history; local worktree is dirty; no checkout, restore, merge, or push performed'
        MainTouched = $false; ForcePush = $false
    } | ConvertTo-Json -Depth 3
    return
}

if ($trackedDirty.Count -gt 0 -or $staged.Count -gt 0 -or $untracked.Count -gt 0) {
    throw "Working tree contains $($trackedDirty.Count) tracked changes, $($staged.Count) staged paths, and $($untracked.Count) untracked paths. All preserved; clean or back up deliberately before merging."
}

if ($ahead -eq 0 -and $behind -gt 0) {
    Invoke-Git @('merge','--ff-only',$remoteRef) | Out-Null
} elseif ($ahead -gt 0 -and $behind -eq 0) {
    Invoke-Git @('push','origin',"HEAD:refs/heads/$ExpectedBranch") | Out-Null
} else {
    try {
        Invoke-Git @('merge','--no-edit',$remoteRef) | Out-Null
    } catch {
        & git -C $RepoRoot merge --abort 2>$null | Out-Null
        throw 'Branch histories diverged with conflicts. The attempted merge was aborted; no untracked files were touched.'
    }
    Invoke-Git @('push','origin',"HEAD:refs/heads/$ExpectedBranch") | Out-Null
}

$localAfter = (Invoke-Git @('rev-parse','HEAD') | Out-String).Trim()
$remoteLine = (Invoke-Git @('ls-remote','--heads','origin',"refs/heads/$ExpectedBranch") | Out-String).Trim()
$remoteAfter = ($remoteLine -split '\s+')[0]
if (-not $localAfter -or $localAfter -ne $remoteAfter) {
    throw 'Post-reconciliation branch head verification did not match.'
}

[pscustomobject]@{
    Branch = $ExpectedBranch; LocalHead = $localAfter; RemoteHead = $remoteAfter
    HeadsMatch = $true; AheadBefore = $ahead; BehindBefore = $behind
    TrackedDirtyPreserved = 0; StagedPreserved = 0; UntrackedPreserved = 0
    Action = 'reconciled_without_force_push'; MainTouched = $false; ForcePush = $false
} | ConvertTo-Json -Depth 3
