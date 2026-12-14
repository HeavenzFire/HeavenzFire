[CmdletBinding()]
param([switch]$PreflightOnly, [switch]$StartPeerLink)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 18+ is required. Install it for the current user, then retry.' }
$Version = (& node --version).Trim()
if ($Version -notmatch '^v(18|19|2[0-9])\.') { throw "Node.js 18+ required; detected $Version" }

if ($StartPeerLink) {
    $Bridge = Join-Path $RepoRoot 'UnifiedField\PeerLink\Start-HeavenzFire-Bridge.ps1'
    if (-not (Test-Path -LiteralPath $Bridge)) { throw "Existing PeerLink bridge not found: $Bridge" }
    & $Bridge
}

$Targets = @(
    @{ Name = 'UnifiedField'; Url = 'http://127.0.0.1:8765/health' },
    @{ Name = 'PeerLink'; Url = 'http://127.0.0.1:18990/health' },
    @{ Name = 'Orchestrator'; Url = 'http://127.0.0.1:18797/health' },
    @{ Name = 'Ollama'; Url = 'http://127.0.0.1:11434/api/tags' }
)
$Results = foreach ($Target in $Targets) {
    try {
        $Response = Invoke-RestMethod -Uri $Target.Url -Method Get -TimeoutSec 3
        [pscustomobject]@{ Service = $Target.Name; Url = $Target.Url; Status = 'RESPONDING'; Detail = 'GET succeeded' }
    } catch {
        [pscustomobject]@{ Service = $Target.Name; Url = $Target.Url; Status = 'BLOCKED_OR_OFFLINE'; Detail = $_.Exception.Message }
    }
}
$Results | Format-Table -AutoSize
if ($PreflightOnly) { Write-Host 'Read-only preflight complete.' }
if (($Results | Where-Object Status -ne 'RESPONDING').Count -gt 0) {
    Write-Warning 'One or more local services are unavailable. This script does not fabricate or auto-install missing services.'
    exit 2
}
