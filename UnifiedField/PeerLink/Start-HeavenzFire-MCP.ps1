[CmdletBinding()]
param(
    [switch]$ExposeTunnel,
    [switch]$EnableShell,
    [switch]$FullProfile,
    [switch]$Restart,
    [switch]$RebaselineIntegrity,
    [switch]$RecoverIntegrity,
    [switch]$InitializeIntegrity,
    [string]$HumanForgeRoot
)

$ErrorActionPreference = 'Stop'
if ($InitializeIntegrity -and $RecoverIntegrity) { throw 'Choose either -InitializeIntegrity or -RecoverIntegrity, not both.' }
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'heavenzfire-mcp.cjs'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$Logs = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $State,$Logs -Force | Out-Null
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.verifier'
$LegacyVerifierFile = Join-Path $State 'mcp-token.sha256'

function Get-HfMcpTokenVerifier {
    param([Parameter(Mandatory=$true)][string]$Token)
    $Sha = [Security.Cryptography.SHA256]::Create()
    try {
        $Bytes = [Text.Encoding]::UTF8.GetBytes($Token)
        try { return ([BitConverter]::ToString($Sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() }
        finally { [Array]::Clear($Bytes,0,$Bytes.Length) }
    } finally { $Sha.Dispose() }
}
function Test-HfMcpTokenVerifier {
    param([string]$Token,[string]$VerifierPath)
    if (-not (Test-Path -LiteralPath $VerifierPath)) { return $false }
    $Expected = (Get-Content -LiteralPath $VerifierPath -Raw).Trim().ToLowerInvariant()
    $Actual = Get-HfMcpTokenVerifier -Token $Token
    if ($Expected -notmatch '^[a-f0-9]{64}$') { return $false }
    $Difference = 0
    for ($i=0; $i -lt 64; $i++) {
        $Difference = $Difference -bor ([int][char]$Expected[$i] -bxor [int][char]$Actual[$i])
    }
    return $Difference -eq 0
}
function Write-HfMcpTokenVerifier {
    param([string]$Token,[string]$VerifierPath)
    $Temporary = $VerifierPath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::WriteAllText($Temporary,(Get-HfMcpTokenVerifier -Token $Token),[Text.Encoding]::ASCII)
        if (Test-Path -LiteralPath $VerifierPath) { throw 'Verifier appeared during migration; refusing overwrite.' }
        [IO.File]::Move($Temporary,$VerifierPath)
    } finally {
        if (Test-Path -LiteralPath $Temporary) { Remove-Item -LiteralPath $Temporary -Force }
    }
}
function Test-McpHealthContract {
    param($Health)
    if (-not $Health) { return $false }
    return (
        $Health.ok -eq $true -and
        $Health.service -eq 'heavenzfire-mcp' -and
        $Health.protocol -eq '2025-03-26' -and
        $Health.version -eq '0.2.0' -and
        $Health.host -eq '127.0.0.1' -and
        [int]$Health.port -eq 18888 -and
        $Health.listener -eq $true -and
        $Health.credential.configured -eq $true -and
        $Health.credential.fingerprint -match '^[a-f0-9]{16}$' -and
        $Health.watchdog.status -in @('supervised','unavailable') -and
        [double]$Health.uptimeSeconds -ge 0 -and
        [int]$Health.toolCount -ge 22 -and
        $Health.integrity.verified -eq $true -and
        [int]$Health.integrity.sequence -ge 0 -and
        $Health.integrity.headHash -match '^[a-f0-9]{64}$'
    )
}

function Get-HfMcpFailureDiagnostics {
    param([string]$ErrorLog,[string]$OutputLog,$Process,[string]$LastHealthError)
    try { $Process.Refresh() } catch {}
    $ProcessState = if ($Process.HasExited) { "exited (code $($Process.ExitCode))" } else { "still running (PID $($Process.Id))" }
    $Lines = @("Node child: $ProcessState")
    if ($LastHealthError) { $Lines += "Last health probe: $LastHealthError" }
    foreach ($Item in @(@{Label='Node stderr';Path=$ErrorLog},@{Label='Node stdout';Path=$OutputLog})) {
        $Lines += "--- $($Item.Label) tail (last 40 lines) ---"
        if (Test-Path -LiteralPath $Item.Path) {
            $Tail = @(Get-Content -LiteralPath $Item.Path -Tail 40 -ErrorAction SilentlyContinue)
            if ($Tail.Count) { $Lines += $Tail } else { $Lines += '[log exists but is empty]' }
        } else { $Lines += '[log file was not created]' }
    }
    return ($Lines -join [Environment]::NewLine)
}

if (-not (Test-Path -LiteralPath $TokenFile)) {
    throw 'Persistent DPAPI owner credential is missing. No credential was generated or rotated.'
}
Add-Type -AssemblyName System.Security
$Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
try {
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect(
        $Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser
    )
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally { [Array]::Clear($Bytes,0,$Bytes.Length) }
} finally {
    [Array]::Clear($Encrypted,0,$Encrypted.Length)
}
if (-not $Token -or $Token.Length -lt 40) {
    $Token = $null
    throw 'DPAPI owner credential is invalid; state was not changed.'
}

$VerifierPaths = @()
if (Test-Path -LiteralPath $VerifierFile) { $VerifierPaths += $VerifierFile }
if (Test-Path -LiteralPath $LegacyVerifierFile) { $VerifierPaths += $LegacyVerifierFile }
if ($VerifierPaths.Count -gt 1) {
    $A = (Get-Content -LiteralPath $VerifierFile -Raw).Trim().ToLowerInvariant()
    $B = (Get-Content -LiteralPath $LegacyVerifierFile -Raw).Trim().ToLowerInvariant()
    if ($A -cne $B) { throw 'DPAPI verifier files disagree; refusing startup.' }
}
if ($VerifierPaths.Count -gt 0) {
    $VerifierPath = $VerifierPaths[0]
    if (-not (Test-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierPath)) {
        throw 'DPAPI credential verifier mismatch; refusing startup.'
    }
} else {
    $VerifierPath = $VerifierFile
    Write-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierPath
}
$Verifier = Get-HfMcpTokenVerifier -Token $Token

$Preflight = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($Preflight.Count -gt 1) { throw 'Multiple listeners occupy port 18888; no process was stopped.' }
$Existing = $null
if ($Preflight.Count -eq 1) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 3
        if (-not (Test-McpHealthContract $ExistingHealth)) {
            throw 'Port 18888 is occupied by an incompatible or integrity-unverified service.'
        }
    } catch {
        throw 'Port 18888 is occupied, but the HeavenzFire MCP health contract did not verify. No process was stopped.'
    }
    if (-not $Restart) {
        Write-Host 'A healthy HeavenzFire MCP is already running. No process was restarted.'
        $Token = $null
        exit 0
    }
    $WatchdogTaskNames = @('HeavenzFire-Watchdog','HeavenzFire-MCP-Watchdog','HeavenzFire-MCP-Watchdog-Redundant')
    $WatchdogTaskNames = @('HeavenzFire-Watchdog','HeavenzFire-MCP-Watchdog','HeavenzFire-MCP-Watchdog-Redundant')
    $ActiveWatchdogTasks = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
        $_.TaskName -in $WatchdogTaskNames -and $_.State -eq 'Running'
    })
    $ActiveWatchdogProcesses = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $_.CommandLine -match 'HeavenzFire-MCP-Watchdog\.ps1|mcp-watchdog\.cjs|Start-HeavenzFire-MCPWatchdog\.ps1'
    })
    if ($ActiveWatchdogTasks.Count -gt 0 -or $ActiveWatchdogProcesses.Count -gt 0) {
        throw 'Restart refused while a watchdog owns supervision; stop and coordinate the watchdog handoff explicitly.'
    }
    $PidToRestart = [int]$Preflight[0].OwningProcess
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$PidToRestart"
    $ExpectedEntry = [IO.Path]::GetFullPath($Entry)
    if (-not $Process -or $Process.Name -notin @('node.exe','node') -or
        $Process.CommandLine.IndexOf($ExpectedEntry,[StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw 'Port 18888 is not owned by the exact HeavenzFire MCP entrypoint; no process was stopped.'
    }
    Stop-Process -Id $PidToRestart
    for ($i=0; $i -lt 40 -and (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue); $i++) {
        Start-Sleep -Milliseconds 250
    }
    if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Verified HeavenzFire MCP process did not release port 18888.'
    }
}

$WatchdogStatus = 'unavailable'
try {
    $WatchdogTasks = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
        $_.TaskName -in @('HeavenzFire-Watchdog','HeavenzFire-MCP-Watchdog','HeavenzFire-MCP-Watchdog-Redundant') -and $_.State -eq 'Running'
    })
    $WatchdogProcesses = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
        $_.CommandLine -match 'HeavenzFire-MCP-Watchdog\.ps1|mcp-watchdog\.cjs|Start-HeavenzFire-MCPWatchdog\.ps1'
    })
    if ($WatchdogTasks.Count -gt 0 -or $WatchdogProcesses.Count -gt 0) { $WatchdogStatus = 'supervised' }
} catch {}
$env:HF_MCP_OWNER_TOKEN_HASH = $Verifier
$env:HF_MCP_STATE_DIR = $State
$env:HF_MCP_WATCHDOG_STATUS = $WatchdogStatus
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
$env:HF_MCP_SCOPE = if ($FullProfile) { 'profile' } else { 'repository' }
$env:HF_MCP_INTEGRITY_REBASELINE = if ($RebaselineIntegrity) { '1' } else { '0' }
$env:HF_MCP_INTEGRITY_RECOVERY = if ($RecoverIntegrity) { '1' } else { '0' }
$env:HF_MCP_INTEGRITY_INITIALIZE = if ($InitializeIntegrity) { '1' } else { '0' }
$env:HF_MCP_HOST = '127.0.0.1'
$env:HF_MCP_PORT = '18888'
if ($HumanForgeRoot) {
    $ResolvedHumanForgeRoot = (Resolve-Path -LiteralPath $HumanForgeRoot -ErrorAction Stop).Path
    $ExpectedHumanForgeRoot = 'C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\QuantumLab\HeavenzFire-Studio\apps\human-forge'
    if ($ResolvedHumanForgeRoot.TrimEnd('\') -ine $ExpectedHumanForgeRoot.TrimEnd('\')) {
        throw 'Human Forge scope must match the explicitly authorized application root.'
    }
    $env:HF_MCP_EXTRA_ROOTS = ConvertTo-Json -InputObject @{ 'human-forge' = $ResolvedHumanForgeRoot } -Compress
} else {
    $env:HF_MCP_EXTRA_ROOTS = '{}'
}
$Node = (Get-Command node -ErrorAction Stop).Source
$OutLog = Join-Path $Logs 'mcp.stdout.log'
$ErrLog = Join-Path $Logs 'mcp.stderr.log'
try {
    $Server = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
    $Health = $null
    $LastHealthError = $null
    for ($i=0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
            if (Test-McpHealthContract $Health) { break }
            $LastHealthError = 'HTTP health response did not satisfy Test-McpHealthContract.'
        } catch {
            $LastHealthError = $_.Exception.Message
        }
        if ($Server.HasExited) { break }
    }
    if (-not (Test-McpHealthContract $Health)) {
        $Details = Get-HfMcpFailureDiagnostics -ErrorLog $ErrLog -OutputLog $OutLog -Process $Server -LastHealthError $LastHealthError
        throw ("HeavenzFire MCP failed health/integrity verification. Owner credential was not created or rotated.`n" + $Details)
    }
} finally {
    $env:HF_MCP_OWNER_TOKEN_HASH = $null
    $env:HF_MCP_STATE_DIR = $null
    $env:HF_MCP_WATCHDOG_STATUS = $null
    $env:HF_MCP_EXTRA_ROOTS = $null
    $env:HF_MCP_SCOPE = $null
    $env:HF_MCP_INTEGRITY_REBASELINE = $null
    $env:HF_MCP_INTEGRITY_RECOVERY = $null
    $env:HF_MCP_INTEGRITY_INITIALIZE = $null
    $env:HF_MCP_ENABLE_SHELL = $null
    $env:HF_MCP_HOST = $null
    $env:HF_MCP_PORT = $null
    $env:HF_MCP_ROOT = $null
    $Token = $null
}

Write-Host 'HeavenzFire MCP health and authenticated runtime integrity verified on 127.0.0.1:18888/mcp.'
Write-Host ('Filesystem scope: ' + $(if ($FullProfile) { 'full user profile' } else { 'repository root' }))
if ($EnableShell) { Write-Warning 'Privileged PowerShell execution is ENABLED.' }
else { Write-Host 'PowerShell execution is disabled.' }

if ($ExposeTunnel) {
    $Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cloudflared) {
        Write-Warning 'cloudflared is not installed; no tunnel was started.'
    } else {
        $TunnelOut = Join-Path $Logs 'mcp-tunnel.stdout.log'
        $TunnelErr = Join-Path $Logs 'mcp-tunnel.stderr.log'
        $Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url','http://127.0.0.1:18888') -PassThru -WindowStyle Hidden -RedirectStandardOutput $TunnelOut -RedirectStandardError $TunnelErr
        Start-Sleep -Seconds 5
        $Text = (Get-Content $TunnelOut,$TunnelErr -ErrorAction SilentlyContinue | Out-String)
        $Match = [regex]::Match($Text,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($Match.Success) {
            Set-Content -LiteralPath (Join-Path $State 'mcp-url.txt') -Value ($Match.Value + '/mcp') -NoNewline -Encoding UTF8
            Write-Host "Public HTTPS MCP endpoint: $($Match.Value)/mcp"
        } else {
            Write-Warning "Tunnel started (PID $($Tunnel.Id)), but its URL is not available yet. Check $TunnelOut and $TunnelErr."
        }
    }
} else {
    Write-Host 'No public tunnel started.'
}
