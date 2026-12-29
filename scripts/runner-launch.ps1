$ErrorActionPreference = 'Stop'
$Repo = 'HeavenzFire/HeavenzFire'
$Label = 'heavenzfire-ephemeral'

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'GitHub CLI (gh) is required.' }
gh auth status | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Authenticate GitHub CLI first with gh auth login.' }

$release = Invoke-RestMethod -Uri 'https://api.github.com/repos/actions/runner/releases/latest'
$asset = $release.assets | Where-Object { $_.name -match '^actions-runner-win-x64-.*\.zip$' } | Select-Object -First 1
if (-not $asset) { throw 'No compatible official Windows x64 runner release asset found.' }

$work = Join-Path ([IO.Path]::GetTempPath()) ('hf-ephemeral-runner-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $zip = Join-Path $work 'runner.zip'
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath $work
    Remove-Item -LiteralPath $zip -Force

    # Token comes from the existing gh credential store; it is not exported or written to disk.
    $registrationToken = gh api --method POST "repos/$Repo/actions/runners/registration-token" --jq .token
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($registrationToken)) {
        throw 'GitHub did not return a runner registration token.'
    }
    Push-Location $work
    try {
        & (Join-Path $work 'config.cmd') --url "https://github.com/$Repo" --token $registrationToken --name "hf-ephemeral-$env:COMPUTERNAME-$PID" --labels $Label --ephemeral --unattended --disableupdate
        if ($LASTEXITCODE -ne 0) { throw 'Runner configuration failed.' }
    }
    finally {
        $registrationToken = $null
        Pop-Location
    }

    Write-Host "Ephemeral runner ready; waiting for one job (label: $Label)."
    & (Join-Path $work 'run.cmd')
    if ($LASTEXITCODE -ne 0) { throw "Runner process exited with code $LASTEXITCODE." }
}
finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
