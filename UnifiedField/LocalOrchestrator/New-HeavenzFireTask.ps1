#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$Goal,
    [ValidatePattern('^[0-9a-fA-F]{40}$')]
    [string]$CandidateCommit
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$BaseUrl = 'http://127.0.0.1:18797'
$SecretPath = Join-Path $env:LOCALAPPDATA 'HeavenzFire\orchestrator-api-token.dpapi'
if (-not (Test-Path -LiteralPath $SecretPath)) { throw 'DPAPI-protected orchestrator API token is missing. Run the local orchestrator launcher first.' }
$protected = [IO.File]::ReadAllBytes($SecretPath)
$entropy = [Text.Encoding]::UTF8.GetBytes('HeavenzFire.Orchestrator.ApiToken.v1')
$tokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($protected, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
    $token = [Text.Encoding]::UTF8.GetString($tokenBytes)
    $headers = @{ Authorization = 'Bearer ' + $token }
    $body = @{ goal = $Goal }
    if ($CandidateCommit) { $body.candidateCommit = $CandidateCommit.ToLowerInvariant() }
    $json = $body | ConvertTo-Json -Depth 5
    $response = Invoke-RestMethod -Uri ($BaseUrl + '/api/tasks') -Method Post -Headers $headers -ContentType 'application/json' -Body $json
    if ($response.task.state -ne 'proposed' -or -not $response.task.id) { throw 'Coordinator did not persist a proposed task.' }
    Write-Output 'TASK_PROPOSAL_CREATED'
    Write-Output ('TASK_ID=' + $response.task.id)
    Write-Output ('STATE=' + $response.task.state)
    Write-Output ('CREATED_AT=' + $response.task.createdAt)
    Write-Output 'EXECUTION_STARTED=false'
} finally {
    if ($tokenBytes) { [Array]::Clear($tokenBytes, 0, $tokenBytes.Length) }
}
