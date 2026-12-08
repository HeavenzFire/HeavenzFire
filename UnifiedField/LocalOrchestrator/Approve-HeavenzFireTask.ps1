#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F-]{36}$')]
    [string]$TaskId
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$BaseUrl = 'http://127.0.0.1:18797'
$LocalData = Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$ApiTokenPath = Join-Path $LocalData 'orchestrator-api-token.dpapi'
$ApprovalKeyPath = Join-Path $LocalData 'approval-hmac-key.dpapi'

function Unprotect-LocalSecret {
    param([string]$Path, [string]$EntropyText)
    if (-not (Test-Path -LiteralPath $Path)) { throw "Protected credential missing: $Path" }
    $protected = [IO.File]::ReadAllBytes($Path)
    $entropy = [Text.Encoding]::UTF8.GetBytes($EntropyText)
    return [Security.Cryptography.ProtectedData]::Unprotect($protected, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
}

$apiBytes = Unprotect-LocalSecret -Path $ApiTokenPath -EntropyText 'HeavenzFire.Orchestrator.ApiToken.v1'
$keyBytes = Unprotect-LocalSecret -Path $ApprovalKeyPath -EntropyText 'HeavenzFire.UnifiedField.Approval.HMAC.v1'
try {
    $apiToken = [Text.Encoding]::UTF8.GetString($apiBytes)
    if ($keyBytes.Length -ne 32) { throw 'Approval signing key must contain exactly 32 bytes.' }
    $headers = @{ Authorization = 'Bearer ' + $apiToken }
    $snapshot = Invoke-RestMethod -Uri ($BaseUrl + '/api/tasks') -Headers $headers -Method Get
    $task = @($snapshot.tasks | Where-Object { $_.id -eq $TaskId }) | Select-Object -First 1
    if (-not $task) { throw 'Task ID was not found in the local task ledger.' }
    if ($task.state -ne 'proposed') { throw "Task is not proposed; current state: $($task.state)" }

    $goalBytes = [Text.Encoding]::UTF8.GetBytes([string]$task.goal)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $goalHash = ([BitConverter]::ToString($sha.ComputeHash($goalBytes))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose(); [Array]::Clear($goalBytes, 0, $goalBytes.Length) }

    Write-Host ''
    Write-Host 'TASK PROPOSAL — REVIEW BEFORE SIGNING' -ForegroundColor Cyan
    Write-Host ('Task ID: ' + $task.id)
    Write-Host ('Goal SHA-256: ' + $goalHash)
    Write-Host 'Exact task goal:'
    Write-Host ([string]$task.goal)
    Write-Host ''
    $reason = Read-Host 'Approval reason (required; one line)'
    if ([string]::IsNullOrWhiteSpace($reason) -or $reason.Length -gt 1000 -or $reason.IndexOf([char]10) -ge 0 -or $reason.IndexOf([char]13) -ge 0) {
        throw 'Approval reason must be a non-empty single line of at most 1000 characters.'
    }

    $approvalPhrase = 'APPROVE ' + $task.id
    $confirmation = Read-Host ("Type exactly '" + $approvalPhrase + "' to authorize this task")
    if ($confirmation -cne $approvalPhrase) {
        Write-Host 'Approval declined. No approval evidence was submitted.' -ForegroundColor Yellow
        return
    }

    $approvalId = [Guid]::NewGuid().ToString()
    $approvedBy = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $issuedAt = [DateTime]::UtcNow.ToString('o')
    $action = 'execute_task'
    $canonical = @('HEAVENZFIRE_APPROVAL_V1', $action, $task.id, $goalHash, $approvalId, $approvedBy, $reason, $issuedAt) -join [string][char]10

    $hmac = New-Object System.Security.Cryptography.HMACSHA256 (,$keyBytes)
    try {
        $signatureBytes = $hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($canonical))
        $signature = [Convert]::ToBase64String($signatureBytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
        [Array]::Clear($signatureBytes, 0, $signatureBytes.Length)
    } finally { $hmac.Dispose() }

    $evidence = @{
        version = 1; action = $action; taskId = $task.id; goalHash = $goalHash
        approvalId = $approvalId; approvedBy = $approvedBy; reason = $reason
        issuedAt = $issuedAt; signature = $signature
    }
    $approvalBody = @{ approve = $true; approvalContext = @{ taskId = $task.id; goalHash = $goalHash }; approvalEvidence = $evidence } | ConvertTo-Json -Depth 8
    $approved = Invoke-RestMethod -Uri ($BaseUrl + '/api/tasks/' + $task.id + '/approve') -Method Post -Headers $headers -ContentType 'application/json' -Body $approvalBody
    if ($approved.task.state -ne 'approved') { throw 'Coordinator did not persist the approved state.' }

    Write-Host 'SIGNED APPROVAL VERIFIED AND PERSISTED.' -ForegroundColor Green
    Write-Host ('Approval ID: ' + $approvalId)
    $runPhrase = 'RUN ' + $task.id
    $runConfirmation = Read-Host ("Type exactly '" + $runPhrase + "' to begin the approved 16-role execution")
    if ($runConfirmation -cne $runPhrase) {
        Write-Host 'Task remains approved but has NOT been executed.' -ForegroundColor Yellow
        return
    }

    $run = Invoke-RestMethod -Uri ($BaseUrl + '/api/tasks/' + $task.id + '/run') -Method Post -Headers $headers -ContentType 'application/json' -Body '{}'
    Write-Host ('EXECUTION STATE: ' + $run.task.state)
    Write-Host ('COMPLETED ROLES: ' + $run.completedRoles)
    Write-Host ('FAILED ROLES: ' + $run.failedRoles)
    Write-Host ('VERIFICATION STATUS: ' + $run.task.verificationStatus)
} finally {
    if ($apiBytes) { [Array]::Clear($apiBytes, 0, $apiBytes.Length) }
    if ($keyBytes) { [Array]::Clear($keyBytes, 0, $keyBytes.Length) }
}
