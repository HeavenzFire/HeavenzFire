[CmdletBinding()]
param(
    [switch]$ExposeTunnel,
    [switch]$EnableShell,
    [switch]$FullProfile
)
$ErrorActionPreference = 'Stop'
$PeerLink = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $PeerLink '..\..')).Path
$McpLauncher = Join-Path $PeerLink 'Start-HeavenzFire-MCP.ps1'
$Log = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs\mcp-visible.log'
$UrlFile = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\mcp-url.txt'
$ExpectedRoot = if ($FullProfile) { $env:USERPROFILE } else { $RepoRoot }
$ExpectedShell = [bool]$EnableShell
Write-Host "`n=== HEAVENZFIRE -> GPT ===" -ForegroundColor Cyan
$Health = $null
try { $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2 } catch {}
if ($Health -and $Health.service -ne 'heavenzfire-mcp') { throw 'Port 18888 is occupied by an unrelated service.' }
$Restart = $false
if ($Health) {
    $SameRoot = [string]::Equals([string]$Health.root,[string]$ExpectedRoot,[StringComparison]::OrdinalIgnoreCase)
    $SameShell = [bool]$Health.shellEnabled -eq $ExpectedShell
    if (-not ($SameRoot -and $SameShell)) {
        $OwnerPid = [int]$Health.pid
        if ($OwnerPid -lt 1) { throw 'MCP health omitted a verifiable PID; refusing to restart an unverified process.' }
        $Process = Get-CimInstance Win32_Process -Filter "ProcessId = $OwnerPid" -ErrorAction Stop
        $Entry = Join-Path $PeerLink 'heavenzfire-mcp.cjs'
        if (-not $Process -or $Process.Name -notin @('node.exe','node')) { throw 'MCP PID is not a Node process; refusing restart.' }
        if (-not ([string]$Process.CommandLine).Contains($Entry,[StringComparison]::OrdinalIgnoreCase)) { throw 'MCP PID command line does not match this PeerLink entry; refusing restart.' }
        Write-Host "Restarting verified HeavenzFire MCP PID $OwnerPid to apply requested root/shell settings..." -ForegroundColor Yellow
        Stop-Process -Id $OwnerPid -Force
        for ($i=0; $i -lt 15; $i++) {
            if (-not (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue)) { break }
            Start-Sleep -Milliseconds 500
        }
        if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) { throw 'Verified MCP process stopped but port 18888 remains occupied; refusing another start.' }
        $Restart = $true
    } else { Write-Host "Existing MCP configuration matches. PID=$($Health.pid) shellEnabled=$($Health.shellEnabled) root=$($Health.root)" -ForegroundColor Green }
}
if (-not $Health -or $Restart) {
    $Args = @{ ExposeTunnel = [bool]$ExposeTunnel; EnableShell = [bool]$EnableShell; FullProfile = [bool]$FullProfile }
    & $McpLauncher @Args
}
$Health = $null
for ($i=0; $i -lt 20; $i++) {
    try {
        $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($Health.ok -and $Health.service -eq 'heavenzfire-mcp') { break }
    } catch { $Health = $null }
    Start-Sleep -Milliseconds 500
}
if (-not $Health -or -not $Health.ok) { throw 'HeavenzFire MCP health verification failed after launch.' }
if ([bool]$Health.shellEnabled -ne $ExpectedShell) { throw 'MCP shell state does not match requested launcher setting.' }
if (-not [string]::Equals([string]$Health.root,[string]$ExpectedRoot,[StringComparison]::OrdinalIgnoreCase)) { throw 'MCP filesystem root does not match requested launcher scope.' }
Write-Host ("VERIFIED HEALTH: ok={0} pid={1} shellEnabled={2} root={3}" -f $Health.ok,$Health.pid,$Health.shellEnabled,$Health.root) -ForegroundColor Green
if (Test-Path -LiteralPath $UrlFile) {
    $Url = (Get-Content -LiteralPath $UrlFile -Raw).Trim()
    if ($Url -match '^https://[a-z0-9-]+\.trycloudflare\.com/mcp$') { Write-Host "GPT connector URL: $Url" -ForegroundColor Green }
    else { Write-Warning 'Stored connector URL did not pass the expected HTTPS tunnel format check.' }
}
New-Item -ItemType Directory -Force (Split-Path $Log) | Out-Null
if (-not (Test-Path -LiteralPath $Log)) { New-Item -ItemType File -Path $Log | Out-Null }
Start-Process powershell -ArgumentList '-NoExit','-Command',"`$Host.UI.RawUI.WindowTitle='HeavenzFire MCP - VISIBLE TERMINAL'; Write-Host 'Every GPT tool call prints here live. Ctrl+C stops watching, not the MCP.' -ForegroundColor Cyan; Get-Content '$Log' -Wait -Tail 50"
Write-Host 'Visible terminal opened. GPT connects through HeavenzFire only.' -ForegroundColor Green
