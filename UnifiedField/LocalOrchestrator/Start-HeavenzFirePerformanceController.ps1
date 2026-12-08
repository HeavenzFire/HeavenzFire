#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'

$Controller = Join-Path (Split-Path $PSScriptRoot -Parent) 'QuantumLab\performance-controller.cjs'
$LocalData = Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$ApiSecretPath = Join-Path $LocalData 'orchestrator-api-token.dpapi'
$Entropy = [Text.Encoding]::UTF8.GetBytes('HeavenzFire.Orchestrator.ApiToken.v1')
if (-not (Test-Path -LiteralPath $Controller -PathType Leaf)) { throw 'Performance controller source is missing.' }
if (-not (Test-Path -LiteralPath $ApiSecretPath -PathType Leaf)) { throw 'DPAPI API token is missing; run the coordinator launcher first.' }
$Health = Invoke-RestMethod -Uri 'http://127.0.0.1:18797/health' -Method Get
if ($Health.ok -ne $true -or $Health.authConfigured -ne $true -or $Health.approvalVerifierConfigured -ne $true -or $Health.agentRoles -ne 16 -or $Health.modelAssignments -ne 16 -or $Health.maxParallel -ne 1 -or $Health.activeModelPolicy -ne 'one-loaded-model-at-a-time' -or $Health.timeoutPolicy -ne 'disabled') {
    throw 'Coordinator health does not satisfy the protected 16-role operating contract; performance monitoring was not started.'
}

$Existing = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf('performance-controller.cjs', [StringComparison]::OrdinalIgnoreCase) -ge 0
})
if ($Existing.Count -gt 0) {
    Write-Output ('PERFORMANCE_CONTROLLER=ALREADY_RUNNING')
    Write-Output ('PID=' + $Existing[0].ProcessId)
    return
}

Add-Type -AssemblyName System.Security
$Protected = [IO.File]::ReadAllBytes($ApiSecretPath)
$TokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($Protected, $Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
    $Token = [Text.Encoding]::UTF8.GetString($TokenBytes)
    if ($Token -notmatch '^[A-Za-z0-9._~-]{32,512}$') { throw 'DPAPI API token validation failed.' }
    $env:HF_ORCHESTRATOR_BEARER_TOKEN = $Token
    $env:HF_PERF_HEALTH_URL = 'http://127.0.0.1:18797/health'
    $env:HF_PERF_TASKS_URL = 'http://127.0.0.1:18797/api/tasks'
    $env:HF_PERF_INTERVAL_MS = '30000'
    $Node = (Get-Command node.exe -ErrorAction Stop).Source
    $Process = Start-Process -FilePath $Node -ArgumentList @('"' + $Controller + '"') -WorkingDirectory (Split-Path $Controller -Parent) -WindowStyle Normal -PassThru
}
finally {
    [Array]::Clear($TokenBytes, 0, $TokenBytes.Length)
    $env:HF_ORCHESTRATOR_BEARER_TOKEN = $null
    $env:HF_PERF_HEALTH_URL = $null
    $env:HF_PERF_TASKS_URL = $null
    $env:HF_PERF_INTERVAL_MS = $null
    $Token = $null
}

Write-Output 'PERFORMANCE_CONTROLLER=STARTED'
Write-Output ('PID=' + $Process.Id)
Write-Output 'MODE=READ_ONLY_HASH_CHAINED_OBSERVATIONS'
Write-Output 'AUTO_TUNING=DISABLED'
Write-Output 'INTERVAL_MS=30000'
