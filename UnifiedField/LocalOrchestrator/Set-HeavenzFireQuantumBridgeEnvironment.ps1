#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Clear
)

$ErrorActionPreference = 'Stop'

if ($Clear) {
    Remove-Item Env:\HF_ORCHESTRATOR_BEARER_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:\HF_UNIFIED_FIELD_ORCHESTRATOR_URL -ErrorAction SilentlyContinue
    Write-Output 'QUANTUM_BRIDGE_ENVIRONMENT=CLEARED'
    return
}

$LocalData = Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$ApiSecretPath = Join-Path $LocalData 'orchestrator-api-token.dpapi'
$ApiEntropy = [Text.Encoding]::UTF8.GetBytes('HeavenzFire.Orchestrator.ApiToken.v1')
if (-not (Test-Path -LiteralPath $ApiSecretPath)) {
    throw 'The DPAPI-protected orchestrator API token is missing. Start the local orchestrator with Start-HeavenzFireLocalOrchestrator.ps1 first.'
}

Add-Type -AssemblyName System.Security
$secretBytes = [Security.Cryptography.ProtectedData]::Unprotect(
    [IO.File]::ReadAllBytes($ApiSecretPath),
    $ApiEntropy,
    [Security.Cryptography.DataProtectionScope]::CurrentUser
)
try {
    $token = [Text.Encoding]::UTF8.GetString($secretBytes)
    if ($token -notmatch '^[A-Za-z0-9._~-]{32,512}$') {
        throw 'The DPAPI-protected orchestrator API token failed validation.'
    }

    $publicHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:18797/health' -Method Get -TimeoutSec 3
    if ($publicHealth.ok -ne $true -or $publicHealth.service -ne 'heavenzfire-local-16-agent-orchestrator') {
        throw 'The expected loopback orchestrator is not healthy.'
    }

    $headers = @{ Authorization = 'Bearer ' + $token }
    $quantumHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:18797/api/quantum/health' -Headers $headers -Method Get -TimeoutSec 30
    if ($quantumHealth.ok -ne $true -or $quantumHealth.quantum.simulation_ready -ne $true) {
        throw 'Authenticated quantum bridge health verification failed.'
    }

    $env:HF_ORCHESTRATOR_BEARER_TOKEN = $token
    $env:HF_UNIFIED_FIELD_ORCHESTRATOR_URL = 'http://127.0.0.1:18797'
} finally {
    [Array]::Clear($secretBytes, 0, $secretBytes.Length)
    $token = $null
    $headers = $null
}

Write-Output 'QUANTUM_BRIDGE_ENVIRONMENT=READY'
Write-Output 'HF_UNIFIED_FIELD_ORCHESTRATOR_URL=http://127.0.0.1:18797'
Write-Output 'BEARER_TOKEN_LOADED=TRUE'
Write-Output 'TOKEN_VALUE=NOT_PRINTED'
Write-Output 'SCOPE=THIS_POWERSHELL_PROCESS_AND_CHILD_PROCESSES'
