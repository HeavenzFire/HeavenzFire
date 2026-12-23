[CmdletBinding()]
param(
    [switch]$SkipGitHubCheck,
    [switch]$RequireGitHubCheck,
    [switch]$SkipOllamaCheck,
    [string]$ApproveTaskId,
    [string]$ApprovalGoal,
    [string]$ApprovalReason,
    [int]$Port = 18797
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$orchestrator = Join-Path $PSScriptRoot 'orchestrator.cjs'

function Require-Command([string]$Name, [string]$InstallHint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { throw "$Name is required. $InstallHint" }
}

Require-Command -Name 'node' -InstallHint 'Install Node.js 18 or later.'
$nodeVersion = (& node --version).Trim()
if ($nodeVersion -notmatch '^v(18|19|2[0-9])\.') { throw "Node.js 18+ is required; found $nodeVersion." }
if (-not (Test-Path -LiteralPath $orchestrator -PathType Leaf)) { throw "Orchestrator entry point not found: $orchestrator" }

if ($env:HF_ORCHESTRATOR_BEARER_TOKEN -notmatch '^[A-Za-z0-9._~-]{32,512}$') {
    throw 'HF_ORCHESTRATOR_BEARER_TOKEN must be provisioned in this PowerShell session (32-512 URL-safe characters). See WINDOWS-SETUP.md.'
}
try { $approvalKeyBytes = [Convert]::FromBase64String($env:HF_APPROVAL_HMAC_KEY) }
catch { throw 'HF_APPROVAL_HMAC_KEY must be a Base64-encoded 32-byte key provisioned in this PowerShell session. See WINDOWS-SETUP.md.' }
if ($approvalKeyBytes.Length -ne 32) { throw 'HF_APPROVAL_HMAC_KEY must decode to exactly 32 bytes. See WINDOWS-SETUP.md.' }
[Array]::Clear($approvalKeyBytes, 0, $approvalKeyBytes.Length)

if ($ApproveTaskId -or $ApprovalGoal -or $ApprovalReason) {
    if (-not $ApproveTaskId -or $ApproveTaskId -notmatch '^[0-9a-f-]{36}$' -or -not $ApprovalGoal -or -not $ApprovalReason) {
        throw 'Approval mode requires -ApproveTaskId, -ApprovalGoal, and -ApprovalReason.'
    }
    if ($ApprovalGoal.Length -gt 1200 -or $ApprovalReason.Length -gt 1000) { throw 'Approval goal/reason exceeds its size limit.' }
    $ApprovalGoal = $ApprovalGoal.Trim()
    $confirmation = Read-Host "Review task $ApproveTaskId. Type APPROVE to sign this exact goal and reason"
    if ($confirmation -cne 'APPROVE') { throw 'Approval not issued; no request was sent.' }
    $sha = [Security.Cryptography.SHA256]::Create()
    $goalHash = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($ApprovalGoal)) | ForEach-Object { $_.ToString('x2') })
    $sha.Dispose()
    $approvedBy = if ($env:USERNAME) { $env:USERNAME } else { 'local-user' }
    $env:HF_APPROVAL_HELPER_PATH = Join-Path $PSScriptRoot 'dpapi-approval-verifier.cjs'
    $signer = @'
const { signApprovalEvidence } = require(process.env.HF_APPROVAL_HELPER_PATH);
const [taskId, goalHash, approvedBy, reason] = process.argv.slice(1);
const evidence = signApprovalEvidence(process.env.HF_APPROVAL_HMAC_KEY, {
  action: 'execute_task', taskId, goalHash, approvalId: require('node:crypto').randomUUID(),
  approvedBy, reason, issuedAt: new Date().toISOString()
});
process.stdout.write(JSON.stringify(evidence));
'@
    try { $evidenceJson = & node -e $signer $ApproveTaskId $goalHash $approvedBy $ApprovalReason }
    finally { Remove-Item Env:\HF_APPROVAL_HELPER_PATH -ErrorAction SilentlyContinue }
    if ($LASTEXITCODE -ne 0 -or -not $evidenceJson) { throw 'Local approval evidence signing failed.' }
    $evidence = $evidenceJson | ConvertFrom-Json
    $payload = @{ approve = $true; approvalContext = @{ taskId = $ApproveTaskId; goalHash = $goalHash }; approvalEvidence = $evidence } | ConvertTo-Json -Depth 8 -Compress
    $headers = @{ Authorization = "Bearer $env:HF_ORCHESTRATOR_BEARER_TOKEN" }
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$ApproveTaskId/approve" -Headers $headers -ContentType 'application/json' -Body $payload
    return
}

if ($RequireGitHubCheck -and -not $SkipGitHubCheck) {
    Require-Command -Name 'gh' -InstallHint 'Install GitHub CLI from https://cli.github.com/ and run gh auth login.'
    & gh auth status
    if ($LASTEXITCODE -ne 0) { throw 'GitHub CLI is not authenticated. Run gh auth login, then rerun this script.' }
    Write-Host 'GitHub CLI authentication: verified; credentials remain in GitHub CLI.'
}

$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$Port
if (-not $env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL = 'qwen2.5:0.5b' }
if (-not $env:HF_OLLAMA_URL) { $env:HF_OLLAMA_URL = 'http://127.0.0.1:11434' }

if (-not $SkipOllamaCheck) {
    Require-Command -Name 'ollama' -InstallHint 'Install Ollama from https://ollama.com/ or use -SkipOllamaCheck for coordinator-only health checks.'
    try { $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3 }
    catch { throw 'Ollama is not responding on 127.0.0.1:11434. Start Ollama, then rerun this script.' }
    $model = $env:HF_LOCAL_MODEL
    if (-not ($tags.models | Where-Object { $_.name -eq $model -or $_.model -eq $model })) {
        throw "Configured local model '$model' is not installed. Run: ollama pull $model (or set HF_LOCAL_MODEL to an installed model)."
    }
    Write-Host "Ollama: reachable; configured model '$model' is installed."
} else { Write-Warning 'Ollama checks skipped. Coordinator health does not prove model inference is available.' }

$baseUrl = "http://127.0.0.1:$Port"
$headers = @{ Authorization = "Bearer $env:HF_ORCHESTRATOR_BEARER_TOKEN" }
$process = $null
try {
    $existingHealth = $null
    try { $existingHealth = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 2 } catch {}
    if ($existingHealth -and $existingHealth.ok -eq $true) { throw "A coordinator is already answering at $baseUrl. Verify its authenticated roster before starting another instance." }
    Write-Host "Starting HeavenzFire coordinator on loopback at $baseUrl"
    Write-Host 'Sixteen specialist roles; maximum parallel role calls: four.'
    $process = Start-Process -FilePath 'node' -ArgumentList @('"' + $orchestrator + '"') -WorkingDirectory $repoRoot -PassThru -WindowStyle Normal
    $verified = $false
    for ($attempt = 1; $attempt -le 30; $attempt++) {
        if ($process.HasExited) { throw "Coordinator process exited during startup (exit code $($process.ExitCode))." }
        try {
            $health = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 2
            $agents = Invoke-RestMethod -Uri "$baseUrl/api/agents" -Headers $headers -TimeoutSec 2
            if ($health.ok -ne $true -or $health.bind -ne '127.0.0.1' -or $health.agentRoles -ne 16 -or
                $health.maxParallel -lt 1 -or $health.maxParallel -gt 4 -or $agents.count -ne 16 -or $agents.agents.Count -ne 16) {
                throw 'Coordinator health or authenticated 16-role roster contract failed.'
            }
            $verified = $true
            break
        } catch {
            if ($attempt -eq 30) { throw "Coordinator did not pass health and authenticated roster checks: $($_.Exception.Message)" }
            Start-Sleep -Seconds 1
        }
    }
    if (-not $verified) { throw 'Coordinator startup verification timed out.' }
    [pscustomobject]@{
        status = 'STARTED_AND_HEALTH_CHECKED'
        pid = $process.Id
        url = $baseUrl
        healthOk = $health.ok
        bind = $health.bind
        agentRoles = $health.agentRoles
        authenticatedAgentCount = $agents.count
        maxParallel = $health.maxParallel
        model = $health.model
        note = 'Role roster is configuration, not proof of sixteen independent processes or a live inference task.'
    } | Format-List
    Write-Host "Stop the coordinator with: Stop-Process -Id $($process.Id)"
} catch {
    if ($process -and -not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
    throw
}
