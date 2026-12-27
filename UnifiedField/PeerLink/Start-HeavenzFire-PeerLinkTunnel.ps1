[CmdletBinding()]
param(
    [ValidateRange(1,65535)]
    [int]$Port = 18990,
    [ValidateRange(5,120)]
    [int]$WaitSeconds = 45
)

$ErrorActionPreference = 'Stop'
$HealthUrl = "http://127.0.0.1:$Port/health"
$Health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 3
if ($Health.service -ne 'heavenzfire-peerlink-hub') {
    throw "Expected the HeavenzFire PeerLink hub on port $Port; refusing to tunnel an unrelated service."
}
$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $Cloudflared) { throw 'cloudflared is required. Install it with: winget install --id Cloudflare.cloudflared -e' }

$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$LogDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $StateDir,$LogDir -Force | Out-Null
$Stdout = Join-Path $LogDir 'peerlink-tunnel.stdout.log'
$Stderr = Join-Path $LogDir 'peerlink-tunnel.stderr.log'
$UrlFile = Join-Path $StateDir 'peerlink-hub-url.txt'

$Tunnel = Start-Process -FilePath $Cloudflared.Source -ArgumentList @('tunnel','--no-autoupdate','--url',"http://127.0.0.1:$Port") -PassThru -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr
$Deadline = (Get-Date).AddSeconds($WaitSeconds)
$HubUrl = $null
while ((Get-Date) -lt $Deadline) {
    if ($Tunnel.HasExited) { throw "cloudflared exited with code $($Tunnel.ExitCode). Check $Stderr." }
    $Text = (Get-Content $Stdout,$Stderr -Raw -ErrorAction SilentlyContinue | Out-String)
    $Match = [regex]::Match($Text, 'https://[a-z0-9-]+\.trycloudflare\.com')
    if ($Match.Success) { $HubUrl = $Match.Value; break }
    Start-Sleep -Milliseconds 500
}
if (-not $HubUrl) { throw "Tunnel started (PID $($Tunnel.Id)) but no HTTPS URL appeared within $WaitSeconds seconds. Check $Stdout and $Stderr." }
Set-Content -LiteralPath $UrlFile -Value $HubUrl -NoNewline -Encoding UTF8
Write-Host 'PeerLink HTTPS tunnel is ready.' -ForegroundColor Green
Write-Host "Hub URL: $HubUrl"
Write-Host "Tunnel PID: $($Tunnel.Id)"
Write-Host "URL file: $UrlFile"
Write-Host 'The hub remains loopback-bound. Share the URL and bearer token only with trusted worker machines.'
