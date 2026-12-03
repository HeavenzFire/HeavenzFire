#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('Start', 'Status', 'Stop', 'InstallStartup', 'RemoveStartup')]
    [string]$Action = 'Start',
    [ValidateRange(1024, 65535)]
    [int]$Port = 18810
)

$ErrorActionPreference = 'Stop'
$ServerPath = Join-Path $PSScriptRoot 'tasker-server.cjs'
$Node = Get-Command node -ErrorAction Stop
if (-not (Test-Path -LiteralPath $ServerPath -PathType Leaf)) { throw "Tasker server missing: $ServerPath" }
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) { throw 'LOCALAPPDATA is not set.' }

$StateRoot = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Tasker'
$TokenPath = Join-Path $StateRoot 'api-token.txt'
$PidPath = Join-Path $StateRoot 'tasker.pid'
$StdoutPath = Join-Path $StateRoot 'tasker.stdout.log'
$StderrPath = Join-Path $StateRoot 'tasker.stderr.log'
$BaseUrl = "http://127.0.0.1:$Port"

if (-not (Test-Path -LiteralPath $StateRoot)) {
    New-Item -ItemType Directory -Path $StateRoot -Force | Out-Null
}

$Identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$UserGrant = '{0}:(OI)(CI)F' -f $Identity
& icacls.exe $StateRoot '/inheritance:r' '/grant:r' $UserGrant 'SYSTEM:(OI)(CI)F' 'BUILTIN\Administrators:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict Tasker state directory ACL.' }

if (-not (Test-Path -LiteralPath $TokenPath)) {
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $Bytes = New-Object byte[] 32
        $Rng.GetBytes($Bytes)
        $Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
        [IO.File]::WriteAllText($TokenPath, $Token, [Text.Encoding]::ASCII)
    } finally { $Rng.Dispose() }
    & icacls.exe $TokenPath '/inheritance:r' '/grant:r' ('{0}:F' -f $Identity) 'SYSTEM:F' 'BUILTIN\Administrators:F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict Tasker token file ACL.' }
}

switch ($Action) {
    'InstallStartup' {
        $PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -Action Start -Port ' + $Port
        $TaskAction = New-ScheduledTaskAction -Execute $PowerShell -Argument $Arguments
        $TaskTrigger = New-ScheduledTaskTrigger -AtLogOn -User $Identity
        $TaskPrincipal = New-ScheduledTaskPrincipal -UserId $Identity -LogonType Interactive -RunLevel Limited
        $TaskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        Register-ScheduledTask -TaskName 'HeavenzFire Tasker' -Action $TaskAction -Trigger $TaskTrigger -Principal $TaskPrincipal -Settings $TaskSettings -Description 'Starts the local HeavenzFire Tasker for the signed-in user.' -Force | Out-Null
        [pscustomobject]@{ status = 'STARTUP_INSTALLED'; taskName = 'HeavenzFire Tasker'; trigger = 'AtLogOn'; runLevel = 'Limited'; port = $Port } | ConvertTo-Json -Compress
        break
    }
    'RemoveStartup' {
        Unregister-ScheduledTask -TaskName 'HeavenzFire Tasker' -Confirm:$false -ErrorAction SilentlyContinue
        [pscustomobject]@{ status = 'STARTUP_REMOVED'; taskName = 'HeavenzFire Tasker' } | ConvertTo-Json -Compress
        break
    }
    'Status' {
        try {
            $Health = Invoke-RestMethod -Uri ($BaseUrl + '/health') -TimeoutSec 3
            [pscustomobject]@{ status = 'RUNNING'; url = $BaseUrl; service = $Health.service; version = $Health.version } | ConvertTo-Json -Compress
        } catch {
            [pscustomobject]@{ status = 'STOPPED'; url = $BaseUrl; detail = 'No Tasker health response.' } | ConvertTo-Json -Compress
        }
        break
    }
    'Stop' {
        if (-not (Test-Path -LiteralPath $PidPath)) {
            [pscustomobject]@{ status = 'STOPPED'; reason = 'pid_file_missing' } | ConvertTo-Json -Compress
            break
        }
        $ProcessId = 0
        if (-not [int]::TryParse((Get-Content -LiteralPath $PidPath -Raw).Trim(), [ref]$ProcessId)) {
            throw 'Tasker PID file is invalid; refusing to stop an unidentified process.'
        }
        $ProcessInfo = Get-CimInstance Win32_Process -Filter ("ProcessId = {0}" -f $ProcessId) -ErrorAction SilentlyContinue
        if (-not $ProcessInfo -or -not $ProcessInfo.CommandLine -or $ProcessInfo.CommandLine.IndexOf($ServerPath, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
            Remove-Item -LiteralPath $PidPath -Force -ErrorAction SilentlyContinue
            [pscustomobject]@{ status = 'STOPPED'; reason = 'stale_pid_removed_without_process_termination' } | ConvertTo-Json -Compress
            break
        }
        Stop-Process -Id $ProcessId -ErrorAction Stop
        Remove-Item -LiteralPath $PidPath -Force -ErrorAction SilentlyContinue
        [pscustomobject]@{ status = 'STOP_REQUESTED'; pid = $ProcessId } | ConvertTo-Json -Compress
        break
    }
    'Start' {
        try {
            $Health = Invoke-RestMethod -Uri ($BaseUrl + '/health') -TimeoutSec 2
            [pscustomobject]@{ status = 'ALREADY_RUNNING'; url = $BaseUrl; service = $Health.service } | ConvertTo-Json -Compress
            break
        } catch {}

        $Token = (Get-Content -LiteralPath $TokenPath -Raw).Trim()
        if ($Token.Length -lt 32) { throw 'Tasker API token file is invalid.' }
        $PreviousToken = $env:HF_TASKER_API_TOKEN
        $PreviousLedger = $env:HF_TASKER_LEDGER_PATH
        $PreviousPort = $env:HF_TASKER_PORT
        try {
            $env:HF_TASKER_API_TOKEN = $Token
            $env:HF_TASKER_LEDGER_PATH = Join-Path $StateRoot 'jobs.jsonl'
            $env:HF_TASKER_PORT = [string]$Port
            $Process = Start-Process -FilePath $Node.Source -ArgumentList ('"' + $ServerPath + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $StdoutPath -RedirectStandardError $StderrPath
        } finally {
            $env:HF_TASKER_API_TOKEN = $PreviousToken
            $env:HF_TASKER_LEDGER_PATH = $PreviousLedger
            $env:HF_TASKER_PORT = $PreviousPort
        }
        Set-Content -LiteralPath $PidPath -Value ([string]$Process.Id) -Encoding ASCII
        for ($Attempt = 0; $Attempt -lt 20; $Attempt++) {
            try {
                $Health = Invoke-RestMethod -Uri ($BaseUrl + '/health') -TimeoutSec 2
                [pscustomobject]@{ status = 'STARTED'; pid = $Process.Id; url = $BaseUrl; service = $Health.service; version = $Health.version } | ConvertTo-Json -Compress
                return
            } catch { Start-Sleep -Milliseconds 500 }
        }
        $ProcessInfo = Get-Process -Id $Process.Id -ErrorAction SilentlyContinue
        if (-not $ProcessInfo) { Remove-Item -LiteralPath $PidPath -Force -ErrorAction SilentlyContinue }
        throw "Tasker did not become healthy. Inspect $StderrPath and $StdoutPath."
    }
}
