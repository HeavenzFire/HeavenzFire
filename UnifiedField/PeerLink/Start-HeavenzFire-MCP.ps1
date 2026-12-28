[CmdletBinding()]
param(
    [switch]$ExposeTunnel,
    [switch]$EnableShell,
    [switch]$FullProfile,
    [switch]$Restart,
    [switch]$RebaselineIntegrity,
    [switch]$RecoverIntegrity,
    [string]$HumanForgeRoot
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'heavenzfire-mcp.cjs'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$Logs = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $State,$Logs -Force | Out-Null
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.verifier'
$LegacyVerifierFile = Join-Path $State 'mcp-token.sha256'
function Get-HfMcpTokenVerifier { param([string]$Token) $Sha=[Security.Cryptography.SHA256]::Create(); try { $Bytes=[Text.Encoding]::UTF8.GetBytes($Token); try { return ([BitConverter]::ToString($Sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() } finally { [Array]::Clear($Bytes,0,$Bytes.Length) } } finally { $Sha.Dispose() } }
function Test-HfMcpTokenVerifier { param([string]$Token,[string]$VerifierPath) if (-not (Test-Path -LiteralPath $VerifierPath)) { return $false }; $Expected=(Get-Content -LiteralPath $VerifierPath -Raw).Trim().ToLowerInvariant(); $Actual=Get-HfMcpTokenVerifier -Token $Token; if($Expected -notmatch '^[a-f0-9]{64}$TokenFileExisted = Test-Path -LiteralPath $TokenFile
$VerifierFileExisted = Test-Path -LiteralPath $VerifierFile
$LegacyVerifierFileExisted = Test-Path -LiteralPath $LegacyVerifierFile
if (-not $VerifierFileExisted -and $LegacyVerifierFileExisted) { $VerifierFile = $LegacyVerifierFile; $VerifierFileExisted = $true }
if ($VerifierFileExisted -and $LegacyVerifierFileExisted -and $VerifierFile -ne $LegacyVerifierFile) { if ((Get-Content -LiteralPath $VerifierFile -Raw).Trim().ToLowerInvariant() -cne (Get-Content -LiteralPath $LegacyVerifierFile -Raw).Trim().ToLowerInvariant()) { throw 'DPAPI verifier files disagree; refusing startup.' } }
$PreflightListeners = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($PreflightListeners.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($PreflightListeners.Count -eq 1 -and -not $TokenFileExisted) { throw 'Port 18888 is occupied while the DPAPI token file is missing. No replacement credential was generated and no process was stopped.' }

Add-Type -AssemblyName System.Security
if ($TokenFileExisted) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Encrypted,0,$Encrypted.Length)
    }
} else {
    if ($VerifierFileExisted) { throw 'MCP verifier exists without its DPAPI credential; refusing to generate a replacement.' }
    $Bytes = New-Object byte[] 48
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    $Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $TokenFile -NoNewline
    } finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Plain,0,$Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    }
}
if (-not $Token -or $Token.Length -lt 32) { throw 'MCP bearer token is invalid.' }
if ($VerifierFileExisted) {
    if (-not (Test-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile)) { throw 'MCP DPAPI credential verifier mismatch; refusing startup.' }
} else {
    Write-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile
}
$Verifier = Get-HfMcpTokenVerifier -Token $Token

$Existing = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($Existing.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($Existing.Count -eq 1) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if (-not (Test-McpHealthContract $ExistingHealth)) { throw 'Port 18888 is occupied by an unrelated or incompatible service.' }
    } catch { throw 'Port 18888 is occupied, but the HeavenzFire MCP health endpoint did not verify.' }
    if (-not $TokenFileExisted) { throw 'An older MCP process is running without a DPAPI token file. No process was stopped.' }
    if ($Restart) {
        $PidToRestart = [int]$Existing[0].OwningProcess
        $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$PidToRestart"
        $ExpectedEntry = [IO.Path]::GetFullPath($Entry)
        if ($Process.Name -ne 'node.exe' -or $Process.CommandLine.IndexOf($ExpectedEntry, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'Port 18888 is not owned by the exact HeavenzFire MCP entrypoint; no process was stopped.' }
        Stop-Process -Id $PidToRestart -Force
        for ($i = 0; $i -lt 40 -and (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
        if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) { throw 'Verified HeavenzFire MCP process did not release port 18888.' }
        $Existing = @()
    } else { Write-Warning 'MCP is already running. Use -Restart to apply new settings.' }
}

$env:HF_MCP_OWNER_TOKEN_HASH = $Verifier
$env:HF_MCP_WATCHDOG_STATUS = if (Get-ScheduledTask -TaskName 'HeavenzFire-Watchdog' -ErrorAction SilentlyContinue) { 'supervised' } else { 'unavailable' }
$env:HF_MCP_STATE_DIR = $State
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
if ($HumanForgeRoot) {
    $ResolvedHumanForgeRoot = (Resolve-Path -LiteralPath $HumanForgeRoot -ErrorAction Stop).Path
    $ExpectedHumanForgeRoot = 'C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\QuantumLab\HeavenzFire-Studio\apps\human-forge'
    if ($ResolvedHumanForgeRoot.TrimEnd('\') -ine $ExpectedHumanForgeRoot.TrimEnd('\')) { throw 'Human Forge scope must match the explicitly authorized application root.' }
    $env:HF_MCP_EXTRA_ROOTS = ConvertTo-Json -InputObject @{ 'human-forge' = $ResolvedHumanForgeRoot } -Compress
} else { $env:HF_MCP_EXTRA_ROOTS = '{}' }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
$env:HF_MCP_SCOPE = if ($FullProfile) { 'profile' } else { 'repository' }
if ($RebaselineIntegrity -and $RecoverIntegrity) { throw 'Choose either -RebaselineIntegrity or -RecoverIntegrity, not both.' }
$env:HF_MCP_INTEGRITY_REBASELINE = if ($RebaselineIntegrity) { '1' } else { '0' }
$env:HF_MCP_INTEGRITY_RECOVERY = if ($RecoverIntegrity) { '1' } else { '0' }
$env:HF_MCP_HOST = '127.0.0.1'
$env:HF_MCP_PORT = '18888'
$Node = (Get-Command node -ErrorAction Stop).Source
$OutLog = Join-Path $Logs 'mcp.stdout.log'
$ErrLog = Join-Path $Logs 'mcp.stderr.log'

try {
    if (-not $Existing) {
        $Server = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
        Start-Sleep -Seconds 2
        try { $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 3 }
        catch { throw "HeavenzFire MCP did not start. See $ErrLog" }
        if (-not (Test-McpHealthContract $Health)) { throw 'Unexpected MCP health response after startup.' }
    }
} finally {
    $env:HF_MCP_TOKEN = $null
    $env:HF_MCP_OWNER_TOKEN_HASH = $null
    $env:HF_MCP_WATCHDOG_STATUS = $null
    $env:HF_MCP_STATE_DIR = $null
    $env:HF_MCP_EXTRA_ROOTS = $null
    $env:HF_MCP_SCOPE = $null
    $env:HF_MCP_INTEGRITY_REBASELINE = $null
    $env:HF_MCP_INTEGRITY_RECOVERY = $null
    $Token = $null
}

Write-Host 'HeavenzFire MCP is running on 127.0.0.1:18888/mcp'
Write-Host ('Filesystem scope: ' + $(if ($FullProfile) { 'full user profile' } else { 'repository root' }))
if ($EnableShell) { Write-Warning 'Privileged PowerShell execution is ENABLED for this MCP endpoint.' }
else { Write-Host 'PowerShell execution is disabled. Use -EnableShell only when required.' }
Write-Host 'Run .\Copy-HeavenzFire-MCPKey.ps1 locally to copy the DPAPI-protected bearer key.'

if ($ExposeTunnel) {
    $Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cloudflared) {
        Write-Warning 'cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared -e'
    } else {
        $TunnelOut = Join-Path $Logs 'mcp-tunnel.stdout.log'
        $TunnelErr = Join-Path $Logs 'mcp-tunnel.stderr.log'
        $Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url','http://127.0.0.1:18888') -PassThru -WindowStyle Hidden -RedirectStandardOutput $TunnelOut -RedirectStandardError $TunnelErr
        Start-Sleep -Seconds 5
        $Text = (Get-Content $TunnelOut,$TunnelErr -ErrorAction SilentlyContinue | Out-String)
        $Match = [regex]::Match($Text,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($Match.Success) {
            $McpUrlFile = Join-Path $State 'mcp-url.txt'
            Set-Content -LiteralPath $McpUrlFile -Value ($Match.Value + '/mcp') -NoNewline -Encoding UTF8
            Write-Host "Public HTTPS MCP endpoint: $($Match.Value)/mcp"
            Write-Host 'Keep this tunnel process running. The bearer API key is required for every request.'
        } else {
            Write-Warning "Tunnel started (PID $($Tunnel.Id)), but its URL is not available yet. Check $TunnelOut and $TunnelErr."
        }
    }
} else {
    Write-Host 'No public tunnel started. Add -ExposeTunnel only when a remote MCP client needs HTTPS access.'
}
){return $false}; $Difference=0; for($i=0;$i -lt 64;$i++){$Difference=$Difference -bor ([int][char]$Expected[$i] -bxor [int][char]$Actual[$i])}; return $Difference -eq 0 }
function Write-HfMcpTokenVerifier { param([string]$Token,[string]$VerifierPath) $Tmp=$VerifierPath+'.'+[guid]::NewGuid().ToString('N')+'.tmp'; try{[IO.File]::WriteAllText($Tmp,(Get-HfMcpTokenVerifier -Token $Token),[Text.Encoding]::ASCII); Move-Item -LiteralPath $Tmp -Destination $VerifierPath -Force}finally{if(Test-Path -LiteralPath $Tmp){Remove-Item -LiteralPath $Tmp -Force}} }
function Test-McpHealthContract { param($Health) return ($Health.ok -eq $true -and $Health.service -eq 'heavenzfire-mcp' -and $Health.protocol -eq '2025-03-26' -and $Health.version -eq '0.2.0' -and $Health.host -eq '127.0.0.1' -and [int]$Health.port -eq 18888 -and $Health.listener -eq $true -and $Health.credential.configured -eq $true -and $Health.credential.fingerprint -match '^[a-f0-9]{16}$TokenFileExisted = Test-Path -LiteralPath $TokenFile
$VerifierFileExisted = Test-Path -LiteralPath $VerifierFile
$PreflightListeners = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($PreflightListeners.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($PreflightListeners.Count -eq 1 -and -not $TokenFileExisted) { throw 'Port 18888 is occupied while the DPAPI token file is missing. No replacement credential was generated and no process was stopped.' }

Add-Type -AssemblyName System.Security
if ($TokenFileExisted) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Encrypted,0,$Encrypted.Length)
    }
} else {
    if ($VerifierFileExisted) { throw 'MCP verifier exists without its DPAPI credential; refusing to generate a replacement.' }
    $Bytes = New-Object byte[] 48
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    $Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $TokenFile -NoNewline
    } finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Plain,0,$Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    }
}
if (-not $Token -or $Token.Length -lt 32) { throw 'MCP bearer token is invalid.' }
if ($VerifierFileExisted) {
    if (-not (Test-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile)) { throw 'MCP DPAPI credential verifier mismatch; refusing startup.' }
} else {
    Write-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile
}

$Existing = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($Existing.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($Existing.Count -eq 1) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($ExistingHealth.service -ne 'heavenzfire-mcp') { throw 'Port 18888 is occupied by an unrelated service.' }
    } catch { throw 'Port 18888 is occupied, but the HeavenzFire MCP health endpoint did not verify.' }
    if (-not $TokenFileExisted) { throw 'An older MCP process is running without a DPAPI token file. No process was stopped.' }
    if ($Restart) {
        $PidToRestart = [int]$Existing[0].OwningProcess
        $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$PidToRestart"
        $ExpectedEntry = [IO.Path]::GetFullPath($Entry)
        if ($Process.Name -ne 'node.exe' -or $Process.CommandLine.IndexOf($ExpectedEntry, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'Port 18888 is not owned by the exact HeavenzFire MCP entrypoint; no process was stopped.' }
        Stop-Process -Id $PidToRestart -Force
        for ($i = 0; $i -lt 40 -and (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
        if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) { throw 'Verified HeavenzFire MCP process did not release port 18888.' }
        $Existing = @()
    } else { Write-Warning 'MCP is already running. Use -Restart to apply new settings.' }
}

$env:HF_MCP_TOKEN = $Token
$env:HF_MCP_STATE_DIR = $State
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
if ($HumanForgeRoot) {
    $ResolvedHumanForgeRoot = (Resolve-Path -LiteralPath $HumanForgeRoot -ErrorAction Stop).Path
    $ExpectedHumanForgeRoot = 'C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\QuantumLab\HeavenzFire-Studio\apps\human-forge'
    if ($ResolvedHumanForgeRoot.TrimEnd('\') -ine $ExpectedHumanForgeRoot.TrimEnd('\')) { throw 'Human Forge scope must match the explicitly authorized application root.' }
    $env:HF_MCP_EXTRA_ROOTS = ConvertTo-Json -InputObject @{ 'human-forge' = $ResolvedHumanForgeRoot } -Compress
} else { $env:HF_MCP_EXTRA_ROOTS = '{}' }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
$env:HF_MCP_SCOPE = if ($FullProfile) { 'profile' } else { 'repository' }
$env:HF_MCP_INTEGRITY_REBASELINE = if ($RebaselineIntegrity) { '1' } else { '0' }
$env:HF_MCP_HOST = '127.0.0.1'
$env:HF_MCP_PORT = '18888'
$Node = (Get-Command node -ErrorAction Stop).Source
$OutLog = Join-Path $Logs 'mcp.stdout.log'
$ErrLog = Join-Path $Logs 'mcp.stderr.log'

try {
    if (-not $Existing) {
        $Server = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
        Start-Sleep -Seconds 2
        try { $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 3 }
        catch { throw "HeavenzFire MCP did not start. See $ErrLog" }
        if ($Health.service -ne 'heavenzfire-mcp') { throw 'Unexpected MCP health response after startup.' }
    }
} finally {
    $env:HF_MCP_TOKEN = $null
    $env:HF_MCP_STATE_DIR = $null
    $env:HF_MCP_EXTRA_ROOTS = $null
    $env:HF_MCP_SCOPE = $null
    $env:HF_MCP_INTEGRITY_REBASELINE = $null
    $env:HF_MCP_INTEGRITY_RECOVERY = $null
    $Token = $null
}

Write-Host 'HeavenzFire MCP is running on 127.0.0.1:18888/mcp'
Write-Host ('Filesystem scope: ' + $(if ($FullProfile) { 'full user profile' } else { 'repository root' }))
if ($EnableShell) { Write-Warning 'Privileged PowerShell execution is ENABLED for this MCP endpoint.' }
else { Write-Host 'PowerShell execution is disabled. Use -EnableShell only when required.' }
Write-Host 'Run .\Copy-HeavenzFire-MCPKey.ps1 locally to copy the DPAPI-protected bearer key.'

if ($ExposeTunnel) {
    $Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cloudflared) {
        Write-Warning 'cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared -e'
    } else {
        $TunnelOut = Join-Path $Logs 'mcp-tunnel.stdout.log'
        $TunnelErr = Join-Path $Logs 'mcp-tunnel.stderr.log'
        $Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url','http://127.0.0.1:18888') -PassThru -WindowStyle Hidden -RedirectStandardOutput $TunnelOut -RedirectStandardError $TunnelErr
        Start-Sleep -Seconds 5
        $Text = (Get-Content $TunnelOut,$TunnelErr -ErrorAction SilentlyContinue | Out-String)
        $Match = [regex]::Match($Text,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($Match.Success) {
            $McpUrlFile = Join-Path $State 'mcp-url.txt'
            Set-Content -LiteralPath $McpUrlFile -Value ($Match.Value + '/mcp') -NoNewline -Encoding UTF8
            Write-Host "Public HTTPS MCP endpoint: $($Match.Value)/mcp"
            Write-Host 'Keep this tunnel process running. The bearer API key is required for every request.'
        } else {
            Write-Warning "Tunnel started (PID $($Tunnel.Id)), but its URL is not available yet. Check $TunnelOut and $TunnelErr."
        }
    }
} else {
    Write-Host 'No public tunnel started. Add -ExposeTunnel only when a remote MCP client needs HTTPS access.'
}
 -and $Health.watchdog.status -in @('supervised','unavailable') -and [double]$Health.uptimeSeconds -ge 0 -and $Health.integrity.verified -eq $true) }
$TokenFileExisted = Test-Path -LiteralPath $TokenFile
$VerifierFileExisted = Test-Path -LiteralPath $VerifierFile
$PreflightListeners = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($PreflightListeners.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($PreflightListeners.Count -eq 1 -and -not $TokenFileExisted) { throw 'Port 18888 is occupied while the DPAPI token file is missing. No replacement credential was generated and no process was stopped.' }

Add-Type -AssemblyName System.Security
if ($TokenFileExisted) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Encrypted,0,$Encrypted.Length)
    }
} else {
    if ($VerifierFileExisted) { throw 'MCP verifier exists without its DPAPI credential; refusing to generate a replacement.' }
    $Bytes = New-Object byte[] 48
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    $Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $TokenFile -NoNewline
    } finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Plain,0,$Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    }
}
if (-not $Token -or $Token.Length -lt 32) { throw 'MCP bearer token is invalid.' }
if ($VerifierFileExisted) {
    if (-not (Test-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile)) { throw 'MCP DPAPI credential verifier mismatch; refusing startup.' }
} else {
    Write-HfMcpTokenVerifier -Token $Token -VerifierPath $VerifierFile
}

$Existing = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)
if ($Existing.Count -gt 1) { throw 'Multiple listeners occupy the HeavenzFire MCP port; no process was stopped.' }
if ($Existing.Count -eq 1) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($ExistingHealth.service -ne 'heavenzfire-mcp') { throw 'Port 18888 is occupied by an unrelated service.' }
    } catch { throw 'Port 18888 is occupied, but the HeavenzFire MCP health endpoint did not verify.' }
    if (-not $TokenFileExisted) { throw 'An older MCP process is running without a DPAPI token file. No process was stopped.' }
    if ($Restart) {
        $PidToRestart = [int]$Existing[0].OwningProcess
        $Process = Get-CimInstance Win32_Process -Filter "ProcessId=$PidToRestart"
        $ExpectedEntry = [IO.Path]::GetFullPath($Entry)
        if ($Process.Name -ne 'node.exe' -or $Process.CommandLine.IndexOf($ExpectedEntry, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'Port 18888 is not owned by the exact HeavenzFire MCP entrypoint; no process was stopped.' }
        Stop-Process -Id $PidToRestart -Force
        for ($i = 0; $i -lt 40 -and (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
        if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) { throw 'Verified HeavenzFire MCP process did not release port 18888.' }
        $Existing = @()
    } else { Write-Warning 'MCP is already running. Use -Restart to apply new settings.' }
}

$env:HF_MCP_TOKEN = $Token
$env:HF_MCP_STATE_DIR = $State
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
if ($HumanForgeRoot) {
    $ResolvedHumanForgeRoot = (Resolve-Path -LiteralPath $HumanForgeRoot -ErrorAction Stop).Path
    $ExpectedHumanForgeRoot = 'C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\QuantumLab\HeavenzFire-Studio\apps\human-forge'
    if ($ResolvedHumanForgeRoot.TrimEnd('\') -ine $ExpectedHumanForgeRoot.TrimEnd('\')) { throw 'Human Forge scope must match the explicitly authorized application root.' }
    $env:HF_MCP_EXTRA_ROOTS = ConvertTo-Json -InputObject @{ 'human-forge' = $ResolvedHumanForgeRoot } -Compress
} else { $env:HF_MCP_EXTRA_ROOTS = '{}' }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
$env:HF_MCP_SCOPE = if ($FullProfile) { 'profile' } else { 'repository' }
$env:HF_MCP_INTEGRITY_REBASELINE = if ($RebaselineIntegrity) { '1' } else { '0' }
$env:HF_MCP_HOST = '127.0.0.1'
$env:HF_MCP_PORT = '18888'
$Node = (Get-Command node -ErrorAction Stop).Source
$OutLog = Join-Path $Logs 'mcp.stdout.log'
$ErrLog = Join-Path $Logs 'mcp.stderr.log'

try {
    if (-not $Existing) {
        $Server = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
        Start-Sleep -Seconds 2
        try { $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 3 }
        catch { throw "HeavenzFire MCP did not start. See $ErrLog" }
        if ($Health.service -ne 'heavenzfire-mcp') { throw 'Unexpected MCP health response after startup.' }
    }
} finally {
    $env:HF_MCP_TOKEN = $null
    $env:HF_MCP_STATE_DIR = $null
    $env:HF_MCP_EXTRA_ROOTS = $null
    $env:HF_MCP_SCOPE = $null
    $env:HF_MCP_INTEGRITY_REBASELINE = $null
    $env:HF_MCP_INTEGRITY_RECOVERY = $null
    $Token = $null
}

Write-Host 'HeavenzFire MCP is running on 127.0.0.1:18888/mcp'
Write-Host ('Filesystem scope: ' + $(if ($FullProfile) { 'full user profile' } else { 'repository root' }))
if ($EnableShell) { Write-Warning 'Privileged PowerShell execution is ENABLED for this MCP endpoint.' }
else { Write-Host 'PowerShell execution is disabled. Use -EnableShell only when required.' }
Write-Host 'Run .\Copy-HeavenzFire-MCPKey.ps1 locally to copy the DPAPI-protected bearer key.'

if ($ExposeTunnel) {
    $Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cloudflared) {
        Write-Warning 'cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared -e'
    } else {
        $TunnelOut = Join-Path $Logs 'mcp-tunnel.stdout.log'
        $TunnelErr = Join-Path $Logs 'mcp-tunnel.stderr.log'
        $Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url','http://127.0.0.1:18888') -PassThru -WindowStyle Hidden -RedirectStandardOutput $TunnelOut -RedirectStandardError $TunnelErr
        Start-Sleep -Seconds 5
        $Text = (Get-Content $TunnelOut,$TunnelErr -ErrorAction SilentlyContinue | Out-String)
        $Match = [regex]::Match($Text,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($Match.Success) {
            $McpUrlFile = Join-Path $State 'mcp-url.txt'
            Set-Content -LiteralPath $McpUrlFile -Value ($Match.Value + '/mcp') -NoNewline -Encoding UTF8
            Write-Host "Public HTTPS MCP endpoint: $($Match.Value)/mcp"
            Write-Host 'Keep this tunnel process running. The bearer API key is required for every request.'
        } else {
            Write-Warning "Tunnel started (PID $($Tunnel.Id)), but its URL is not available yet. Check $TunnelOut and $TunnelErr."
        }
    }
} else {
    Write-Host 'No public tunnel started. Add -ExposeTunnel only when a remote MCP client needs HTTPS access.'
}
