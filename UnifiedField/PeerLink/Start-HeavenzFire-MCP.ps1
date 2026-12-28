[CmdletBinding()]
param(
    [switch]$ExposeTunnel,
    [switch]$EnableShell,
    [switch]$FullProfile
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'heavenzfire-mcp.cjs'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$Logs = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $State,$Logs -Force | Out-Null
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.sha256'
$TokenFileExisted = Test-Path -LiteralPath $TokenFile

function Test-McpHealthContract {
    param($Health)
    $Expected = @('ok','service','protocol','version','host','port','listener','credential','watchdog','uptimeSeconds')
    $Actual = @($Health.PSObject.Properties.Name | Sort-Object) -join ','
    $ExpectedText = @($Expected | Sort-Object) -join ','
    if ($ExpectedText -ne $Actual) { return $false }
    $CredentialFields = @($Health.credential.PSObject.Properties.Name | Sort-Object) -join ','
    $WatchdogFields = @($Health.watchdog.PSObject.Properties.Name | Sort-Object) -join ','
    return ($Health.ok -eq $true -and $Health.service -eq 'heavenzfire-mcp' -and
        $Health.protocol -eq '2025-03-26' -and $Health.version -eq '0.2.0' -and
        $Health.host -eq '127.0.0.1' -and $Health.port -eq 18888 -and
        $Health.listener -eq $true -and $Health.credential.configured -eq $true -and
        $Health.credential.fingerprint -match '^[a-f0-9]{16}$' -and
        $CredentialFields -eq 'configured,fingerprint' -and $WatchdogFields -eq 'status' -and
        $Health.watchdog.status -in @('supervised','unavailable') -and
        [double]$Health.uptimeSeconds -ge 0)
}

$Existing = Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue
if ($Existing) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if (-not (Test-McpHealthContract $ExistingHealth)) { throw 'Port 18888 is occupied by an unrelated or incompatible service.' }
    } catch {
        throw 'Port 18888 is occupied, but the HeavenzFire MCP health endpoint did not verify.'
    }
    Write-Warning 'MCP is already running. Launcher flags do not change the existing process root or shell permissions; restart it to apply different settings.'
}

Add-Type -AssemblyName System.Security
if (-not $TokenFileExisted) { throw 'Persistent MCP owner credential is missing. Run Initialize-HeavenzFire-MCPKey.ps1 explicitly; startup never creates or rotates owner credentials.' }
if (Test-Path -LiteralPath $VerifierFile) {
    $Verifier = (Get-Content -LiteralPath $VerifierFile -Raw).Trim().ToLowerInvariant()
    if ($Verifier -notmatch '^[a-f0-9]{64}$') { throw 'Persistent MCP verifier is corrupt; credential was not changed.' }
} else {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Encrypted,0,$Encrypted.Length)
    }
    if (-not $Token -or $Token.Length -lt 32) { throw 'MCP bearer token is invalid.' }
}

Remove-Item Env:\HF_MCP_TOKEN -ErrorAction SilentlyContinue
Remove-Item Env:\HF_MCP_TOKEN_HASH -ErrorAction SilentlyContinue
if ($Verifier) { $env:HF_MCP_TOKEN_HASH = $Verifier }
else { $env:HF_MCP_TOKEN = $Token }
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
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
    Remove-Item Env:\HF_MCP_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:\HF_MCP_TOKEN_HASH -ErrorAction SilentlyContinue
    $Token = $null
    $Verifier = $null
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
