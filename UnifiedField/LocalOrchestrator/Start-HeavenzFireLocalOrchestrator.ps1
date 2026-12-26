#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'

$Server = Join-Path $PSScriptRoot 'orchestrator.cjs'
$ModelPoolPath = Join-Path $PSScriptRoot 'model-pool.json'
$HealthUrl = 'http://127.0.0.1:18797/health'
$LocalData = Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$ApiSecretPath = Join-Path $LocalData 'orchestrator-api-token.dpapi'
$ApprovalSecretPath = Join-Path $LocalData 'approval-hmac-key.dpapi'
$ApiEntropy = [Text.Encoding]::UTF8.GetBytes('HeavenzFire.Orchestrator.ApiToken.v1')
$ApprovalEntropy = [Text.Encoding]::UTF8.GetBytes('HeavenzFire.UnifiedField.Approval.HMAC.v1')

if (-not (Test-Path -LiteralPath $Server)) { throw "Orchestrator entrypoint missing: $Server" }
if (-not (Test-Path -LiteralPath $ModelPoolPath)) { throw "Model pool missing: $ModelPoolPath" }
Add-Type -AssemblyName System.Security
if (-not (Test-Path -LiteralPath $LocalData)) { New-Item -ItemType Directory -Path $LocalData -Force | Out-Null }

function Get-OrCreateApiToken {
    param([string]$Path, [byte[]]$Entropy)
    if (-not (Test-Path -LiteralPath $Path)) {
        $randomBytes = New-Object byte[] 48
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
        $token = [Convert]::ToBase64String($randomBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
        [Array]::Clear($randomBytes, 0, $randomBytes.Length)
        $plain = [Text.Encoding]::UTF8.GetBytes($token)
        $protected = [Security.Cryptography.ProtectedData]::Protect($plain, $Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [IO.File]::WriteAllBytes($Path, $protected)
        return ,$plain
    }
    $protectedBytes = [IO.File]::ReadAllBytes($Path)
    return ,[Security.Cryptography.ProtectedData]::Unprotect($protectedBytes, $Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
}

function Get-OrCreateApprovalKey {
    param([string]$Path, [byte[]]$Entropy)
    if (-not (Test-Path -LiteralPath $Path)) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $protected = [Security.Cryptography.ProtectedData]::Protect($bytes, $Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [IO.File]::WriteAllBytes($Path, $protected)
        return ,$bytes
    }
    $protectedBytes = [IO.File]::ReadAllBytes($Path)
    return ,[Security.Cryptography.ProtectedData]::Unprotect($protectedBytes, $Entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
}

$apiBytes = Get-OrCreateApiToken -Path $ApiSecretPath -Entropy $ApiEntropy
$approvalBytes = Get-OrCreateApprovalKey -Path $ApprovalSecretPath -Entropy $ApprovalEntropy
try {
    $apiToken = [Text.Encoding]::UTF8.GetString($apiBytes)
    if ($apiToken -notmatch '^[A-Za-z0-9._~-]{32,512}$' -or $approvalBytes.Length -ne 32) { throw 'Protected credential validation failed.' }
    $env:HF_ORCHESTRATOR_BEARER_TOKEN = $apiToken
    $env:HF_APPROVAL_HMAC_KEY = [Convert]::ToBase64String($approvalBytes)
} finally {
    [Array]::Clear($apiBytes, 0, $apiBytes.Length)
    [Array]::Clear($approvalBytes, 0, $approvalBytes.Length)
}
$Pool = Get-Content -LiteralPath $ModelPoolPath -Raw | ConvertFrom-Json
if ($Pool.schemaVersion -ne 1 -or $Pool.gateway.provider -ne 'heavenzfire-inference-fabric-openai-compatible' -or $Pool.gateway.baseUrl -ne 'http://127.0.0.1:11820' -or $Pool.gateway.activeModel -ne 'heavenzfire-unified' -or $Pool.resourcePolicy.oneLoadedModelAtATime -ne $true -or $Pool.resourcePolicy.maxParallel -ne 1) {
    throw 'Model pool failed loopback gateway or single-model resource-policy validation.'
}
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = '18797'
$env:HF_ORCHESTRATOR_PROVIDER = 'heavenzfire-api'
$env:HF_ORCHESTRATOR_EXECUTION_MODEL = 'dependency-dag'
$env:HF_LOCAL_MODEL = $Pool.gateway.activeModel
$env:HF_LLAMA_CPP_MODEL = $Pool.gateway.activeModel
$env:HF_LLAMA_CPP_URL = $Pool.gateway.baseUrl
$env:HF_GATEWAY_URL = $Pool.gateway.baseUrl
$env:HF_GATEWAY_MODEL = $Pool.gateway.activeModel
$env:HF_GATEWAY_API_KEY = $apiToken
$env:HF_GATEWAY_PROVIDER = 'openai'
$env:HF_ORCHESTRATOR_MODEL_POOL_PATH = $ModelPoolPath

$models = Invoke-RestMethod -Uri ($Pool.gateway.baseUrl + '/v1/models') -Method Get
$installed = @($models.data | ForEach-Object { $_.id })
if ($installed -notcontains $env:HF_LOCAL_MODEL) { throw "Required local gateway model is not exposed: $($env:HF_LOCAL_MODEL)" }

$existing = $null
try { $existing = Invoke-RestMethod -Uri $HealthUrl -Method Get } catch {}
if ($existing -and $existing.ok -eq $true -and $existing.service -eq 'heavenzfire-local-16-agent-orchestrator') {
    if ($existing.approvalVerifierConfigured -eq $true -and $existing.authConfigured -eq $true) {
        Write-Output 'HEAVENZFIRE_LOCAL_ORCHESTRATOR=HEALTHY'
        Write-Output 'APPROVAL_VERIFIER=DPAPI_HMAC_INTERACTIVE'
        Write-Output 'API_AUTH=BEARER_REQUIRED'
        Write-Output ('PORT=' + $existing.port)
        Write-Output ('PROVIDER=' + $existing.provider)
        Write-Output ('EXECUTION=' + $existing.execution)
        return
    }
    throw 'Port 18797 is occupied by an orchestrator without the required approval/auth integration. Stop/restart it explicitly after reviewing the change; this launcher will not kill an existing process.'
}

$listeners = @(netstat.exe -ano | Select-String -SimpleMatch ':18797' | Where-Object { $_.Line -match '\sLISTENING\s' })
if ($listeners.Count -gt 0) {
    throw 'Port 18797 is occupied by an unverified process. Refusing to stop or replace it.'
}

$Node = (Get-Command node.exe -ErrorAction Stop).Source
$LogDir = Join-Path $LocalData 'logs'
if (-not (Test-Path -LiteralPath $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$LogStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$StdOut = Join-Path $LogDir ('orchestrator-' + $LogStamp + '.stdout.log')
$StdErr = Join-Path $LogDir ('orchestrator-' + $LogStamp + '.stderr.log')
$process = Start-Process -FilePath $Node -ArgumentList @('"' + $Server + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Normal -PassThru -RedirectStandardOutput $StdOut -RedirectStandardError $StdErr
Start-Sleep -Milliseconds 900
if ($process.HasExited) {
    $detail = if (Test-Path -LiteralPath $StdErr) { Get-Content -LiteralPath $StdErr -Raw } else { 'No stderr log was created.' }
    throw ('Orchestrator exited during startup. stderr: ' + $detail)
}
try { $health = Invoke-RestMethod -Uri $HealthUrl -Method Get -TimeoutSec 3 }
catch {
    $detail = 'No stderr log.'
    if (Test-Path -LiteralPath $StdErr) { $detail = Get-Content -LiteralPath $StdErr -Raw }
    throw ('Orchestrator did not become healthy within 3 seconds. stderr: ' + $detail)
}
if ($health.ok -ne $true -or $health.service -ne 'heavenzfire-local-16-agent-orchestrator' -or $health.approvalVerifierConfigured -ne $true -or $health.authConfigured -ne $true) {
    throw 'Orchestrator process started but approval/auth health verification failed. No automatic restart or process termination was attempted.'
}

Write-Output 'HEAVENZFIRE_LOCAL_ORCHESTRATOR=HEALTHY'
Write-Output 'APPROVAL_VERIFIER=DPAPI_HMAC_INTERACTIVE'
Write-Output 'API_AUTH=BEARER_REQUIRED'
Write-Output ('PID=' + $process.Id)
Write-Output ('PORT=' + $health.port)
Write-Output ('PROVIDER=' + $health.provider)
Write-Output ('EXECUTION=' + $health.execution)
