# Start-HeavenzFire-GPT.ps1 - one script, like Desktop Commander used to be, but yours.
# Starts HeavenzFire MCP + tunnel if needed, opens a VISIBLE terminal showing
# every GPT tool call live, prints the connector URL. Shell stays disabled.
$ErrorActionPreference = 'Stop'
$PeerLink = 'C:\Users\rucke\HeavenzFire\e2e-light\UnifiedField\PeerLink'
$Log = "$env:LOCALAPPDATA\HeavenzFire\logs\mcp-visible.log"
$UrlFile = "$env:LOCALAPPDATA\HeavenzFire\state\mcp-url.txt"
Write-Host "`n=== HEAVENZFIRE -> GPT ===" -ForegroundColor Cyan
try { $h = Invoke-RestMethod http://127.0.0.1:18888/health -TimeoutSec 2 } catch { $h = $null }
if (-not $h.ok) {
    Write-Host 'Starting HeavenzFire MCP + tunnel...' -ForegroundColor Yellow
    & "$PeerLink\Start-HeavenzFire-MCP.ps1" -ExposeTunnel
} else { Write-Host 'HeavenzFire MCP already running.' -ForegroundColor Green }
for ($i = 0; $i -lt 20; $i++) {
    try { if ((Invoke-RestMethod http://127.0.0.1:18888/health -TimeoutSec 2).ok) { break } } catch {}
    Start-Sleep 1
}
Invoke-RestMethod http://127.0.0.1:18888/health | ConvertTo-Json
if (Test-Path $UrlFile) {
    $Url = (Get-Content $UrlFile -Raw).Trim()
    Write-Host "`nGPT connector URL: $Url" -ForegroundColor Green
    Write-Host 'If this URL changed, update it in ChatGPT > HeavenzFire plugin settings.' -ForegroundColor Yellow
}
New-Item -ItemType Directory -Force (Split-Path $Log) | Out-Null
if (-not (Test-Path $Log)) { New-Item -ItemType File $Log | Out-Null }
Start-Process powershell -ArgumentList '-NoExit','-Command',"`$Host.UI.RawUI.WindowTitle='HeavenzFire MCP - VISIBLE TERMINAL'; Write-Host 'Every GPT tool call prints here live. Ctrl+C stops watching, not the MCP.' -ForegroundColor Cyan; Get-Content '$Log' -Wait -Tail 50"
Write-Host "`nVisible terminal opened. GPT connects through HeavenzFire only." -ForegroundColor Green
