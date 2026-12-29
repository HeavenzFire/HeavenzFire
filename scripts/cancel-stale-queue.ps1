param(
  [string]$Repo = $(if ($env:GH_REPO) { $env:GH_REPO } else { "HeavenzFire/HeavenzFire" }),
  [string]$Branch = $(if ($env:GH_BRANCH) { $env:GH_BRANCH } else { "hardbake/local-orchestrator-dots" }),
  [switch]$Apply
)

$ErrorActionPreference = "Stop"
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "GitHub CLI (gh) is required." }
gh auth status | Out-Null
if ($LASTEXITCODE -ne 0) { throw "GitHub CLI authentication is required." }

$protectedIds = @("52527517835", "52151447337")
$eligible = [System.Collections.Generic.List[object]]::new()
foreach ($status in @("queued", "pending")) {
  $endpoint = "repos/$Repo/actions/runs?branch=$Branch&status=$status&per_page=100"
  $raw = gh api --paginate --slurp $endpoint
  if ($LASTEXITCODE -ne 0) { throw "Failed to list $status workflow runs." }
  $pages = ($raw -join "`n") | ConvertFrom-Json
  foreach ($page in $pages) {
    foreach ($run in $page.workflow_runs) {
      if ($null -eq $run.id) { continue }
      $id = [string]$run.id
      $identity = "$($run.name) $($run.path)"
      if ($protectedIds -contains $id) { continue }
      if ($identity -match '(?i)launch|cascade') { continue }
      $eligible.Add($run)
    }
  }
}

$unique = $eligible | Sort-Object -Property id -Unique
$cancelled = 0
$failed = 0
foreach ($run in $unique) {
  $mode = if ($Apply) { "CANCEL" } else { "DRY-RUN" }
  Write-Output ("{0} run={1} workflow={2} branch={3} status={4}" -f $mode, $run.id, $run.name, $run.head_branch, $run.status)
  if ($Apply) {
    gh api -X POST "repos/$Repo/actions/runs/$($run.id)/cancel" | Out-Null
    if ($LASTEXITCODE -eq 0) { $cancelled++ } else { $failed++ }
  }
}
Write-Output ("eligible={0} cancelled={1} failed={2} mode={3} protected={4}" -f @($unique).Count, $cancelled, $failed, $(if ($Apply) { "apply" } else { "dry-run" }), ($protectedIds -join ","))
if ($failed -gt 0) { exit 1 }
