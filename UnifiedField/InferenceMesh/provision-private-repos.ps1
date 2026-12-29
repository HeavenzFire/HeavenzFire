[CmdletBinding()]
param([switch]$WhatIf)

$ErrorActionPreference = 'Stop'
$ManifestPath = Join-Path $PSScriptRoot 'private-repo-provisioning.json'
$Manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'GitHub CLI (gh) is required; no repository was created.'
}
gh auth status
if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI authentication is unavailable; no repository was created.' }

foreach ($Repo in $Manifest.repositories) {
    $FullName = "$($Manifest.owner)/$($Repo.name)"
    if ($WhatIf) {
        Write-Output "WOULD CREATE PRIVATE REPOSITORY: $FullName"
        continue
    }
    gh repo view $FullName --json name,visibility 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Output "EXISTS: $FullName"
        continue
    }
    gh repo create $FullName --private --description $Repo.purpose --disable-issues --disable-wiki
    if ($LASTEXITCODE -ne 0) { throw "Repository creation failed: $FullName" }
    Write-Output "CREATED PRIVATE REPOSITORY: $FullName"
}

Write-Output 'Provisioning complete. No source was cloned, pulled, or downloaded; no model weights or credentials were accessed.'
