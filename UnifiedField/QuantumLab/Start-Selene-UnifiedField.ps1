#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateRange(1024,65535)]
    [int]$Port = 8802
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Server = Join-Path $Root 'Selene-UnifiedField-Server.cjs'
$Node = (Get-Command node.exe -ErrorAction Stop).Source
$env:SOPHIA_PORT = [string]$Port
$HealthUrl = "http://127.0.0.1:$Port/health"
$Url = "http://127.0.0.1:$Port/selene"

$Healthy = $false
try {
    $Health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
    $Healthy = ($Health.ok -eq $true -and $Health.port -eq $Port)
} catch {}

if (-not $Healthy) {
    if (-not (Test-Path -LiteralPath $Server)) { throw "Selene server missing: $Server" }
    Start-Process -FilePath $Node -ArgumentList ('"' + $Server + '"') -WorkingDirectory $Root -WindowStyle Hidden | Out-Null
    for ($i = 0; $i -lt 30 -and -not $Healthy; $i++) {
        Start-Sleep -Milliseconds 250
        try {
            $Health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 1
            $Healthy = ($Health.ok -eq $true -and $Health.port -eq $Port)
        } catch {}
    }
}
if (-not $Healthy) { throw "Selene Unified Field interface did not start on 127.0.0.1:$Port." }
Start-Process chrome.exe -ArgumentList @('--new-tab', $Url)
Write-Output "SOPHIA Unified Field interface: $Url"
