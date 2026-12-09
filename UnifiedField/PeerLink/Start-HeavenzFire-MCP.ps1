[CmdletBinding()]
param([switch]$ExposeTunnel,[switch]$EnableShell,[switch]$FullProfile)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'heavenzfire-mcp.cjs'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$Logs = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $State,$Logs -Force | Out-Null
$TokenFile = Join-Path $State 'mcp-token.dpapi'

Add-Type -AssemblyName System.Security
if (Test-Path $TokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -Raw $TokenFile).Trim())
    $Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($Bytes) }
    finally { [Array]::Clear($Bytes,0,$Bytes.Length); [Array]::Clear($Encrypted,0,$Encrypted.Length) }
} else {
    $Bytes = New-Object byte[] 48
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    $Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -NoNewline $TokenFile
    } finally {
        [Array]::Clear($Bytes,0,$Bytes.Length)
        [Array]::Clear($Plain,0,$Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    }
}

$env:HF_MCP_TOKEN = $Token
$env:HF_MCP_ROOT = if ($FullProfile) { $env:USERPROFILE } else { $Root }
$env:HF_MCP_ENABLE_SHELL = if ($EnableShell) { '1' } else { '0' }
$env:HF_MCP_HOST = '127.0.0.1'
$env:HF_MCP_PORT = '18888'
$Node = (Get-Command node -ErrorAction Stop).Source
$OutLog = Join-Path $Logs 'mcp.stdout.log'
$ErrLog = Join-Path $Logs 'mcp.stderr.log'
$Existing = Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue
if ($Existing) {
    try {
        $ExistingHealth = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($ExistingHealth.service -ne 'heavenzfire-mcp') { throw 'Port 18888 is occupied by an unrelated service.' }
    } catch { throw 'Port 18888 is occupied, but the HeavenzFire MCP health endpoint did not verify.' }
} else {
    $Server = Start-Process -FilePath $Node -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $Root -PassThru -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog
    $env:HF_MCP_TOKEN = $null
    $Token = $null
    Start-Sleep -Seconds 2
    try { $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 3 }
    catch { throw "HeavenzFire MCP did not start. See $ErrLog" }
}

Write-Host 'HeavenzFire MCP is running on 127.0.0.1:18888/mcp'
Write-Host 'Run .\Copy-HeavenzFire-MCPKey.ps1 to copy the DPAPI-protected bearer key to your clipboard.'

if ($ExposeTunnel) {
    $Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $Cloudflared) {
        Write-Warning 'cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared -e'
        Write-Warning 'Then rerun this launcher to create the outbound HTTPS tunnel.'
    } else {
        $TunnelOut = Join-Path $Logs 'mcp-tunnel.stdout.log'
        $TunnelErr = Join-Path $Logs 'mcp-tunnel.stderr.log'
        $Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url','http://127.0.0.1:18888') -PassThru -WindowStyle Hidden -RedirectStandardOutput $TunnelOut -RedirectStandardError $TunnelErr
        Start-Sleep -Seconds 5
        $Text = (Get-Content $TunnelOut,$TunnelErr -ErrorAction SilentlyContinue | Out-String)
        $Match = [regex]::Match($Text,'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($Match.Success) {
            Write-Host "Public HTTPS MCP endpoint: $($Match.Value)/mcp"
            Write-Host 'Keep this tunnel process running. The bearer API key above is required for every request.'
        } else {
            Write-Warning "Tunnel started (PID $($Tunnel.Id)), but its URL is not available yet. Check $TunnelOut and $TunnelErr."
        }
    }
}
