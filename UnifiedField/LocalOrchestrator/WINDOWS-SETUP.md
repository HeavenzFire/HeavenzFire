# Windows workstation setup — Unified Field Dots private alpha

This is a local private alpha. The coordinator binds to 127.0.0.1 only. The sixteen entries are specialist role prompts dispatched through a configured model, not sixteen independent model processes. Maximum role concurrency is four. Workers do not receive shell, filesystem, browser, or GitHub write tools.

## Prerequisites

- Windows PowerShell 5.1 or later
- Node.js 18–29
- Ollama with qwen2.5:0.5b installed (unless deliberately using -SkipOllamaCheck for coordinator-only health checks)
- Python 3.11+ only when using the shared registry / quantum bridge
- GitHub CLI is optional; the local coordinator does not require GitHub authentication

Install Node.js and Ollama from their official sites. Start Ollama and install the default model:

~~~powershell
ollama pull qwen2.5:0.5b
ollama list
~~~

Set HF_LOCAL_MODEL to another exact installed Ollama model name if desired. The launcher and orchestrator now use the same default: qwen2.5:0.5b.

## Provision secrets in this PowerShell session

The service requires a private API bearer token and a 32-byte HMAC approval key. Generate them locally in the same PowerShell window you will use to launch the service. These commands do not print the generated values, write them to the repository, or send them anywhere.

~~~powershell
$tokenBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($tokenBytes)
$env:HF_ORCHESTRATOR_BEARER_TOKEN = [Convert]::ToBase64String($tokenBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$keyBytes = New-Object byte[] 32
$rng.GetBytes($keyBytes)
$env:HF_APPROVAL_HMAC_KEY = [Convert]::ToBase64String($keyBytes)
$rng.Dispose()
[Array]::Clear($tokenBytes, 0, $tokenBytes.Length)
[Array]::Clear($keyBytes, 0, $keyBytes.Length)
~~~

Keep this PowerShell session open. The launcher validates formats and lengths but never prints either secret. The values are inherited by the local Node process and are not committed. Generate a new pair in a new terminal session. Existing signed approval evidence is invalid after rotating the HMAC key.

## Start and verify

From the repository root, run:

~~~powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1
~~~

The launcher starts Node in a separate window, then verifies /health and the bearer-authenticated /api/agents response. It fails closed and stops the child process if startup verification does not pass. It does not require gh auth login. To add an optional local GitHub CLI check, use -RequireGitHubCheck.

Expected launcher summary fields:

~~~text
status                    : STARTED_AND_HEALTH_CHECKED
healthOk                  : True
bind                      : 127.0.0.1
agentRoles                : 16
authenticatedAgentCount   : 16
maxParallel               : 1..4
~~~

The process PID is printed. Stop it with the printed command, or:

~~~powershell
Stop-Process -Id <PID>
~~~

Independent manual verification from another PowerShell window (set $headers in that window to the same bearer token; do not paste it into chat):

~~~powershell
$headers = @{ Authorization = "Bearer $env:HF_ORCHESTRATOR_BEARER_TOKEN" }
$health = Invoke-RestMethod http://127.0.0.1:18797/health
$agents = Invoke-RestMethod -Uri http://127.0.0.1:18797/api/agents -Headers $headers
if ($health.ok -ne $true -or $health.bind -ne '127.0.0.1' -or $health.agentRoles -ne 16 -or $health.maxParallel -gt 4) { throw 'Health contract failed' }
if ($agents.count -ne 16 -or $agents.agents.Count -ne 16) { throw 'Authenticated roster contract failed' }
$health | Select-Object ok, bind, agentRoles, maxParallel, provider, model
$agents | Select-Object count, executionModel
~~~

/health is intentionally unauthenticated and reports process health. /api/agents requires Authorization: Bearer plus HF_ORCHESTRATOR_BEARER_TOKEN. A 16-role roster is configuration evidence, not proof of sixteen live worker processes. A healthy coordinator does not prove that Ollama inference has completed successfully.

For coordinator-only startup without checking Ollama/model availability:

~~~powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1 -SkipOllamaCheck
~~~

This is not an inference-ready configuration. The API still requires both secrets.

## Submit and approve a task

All /api/* routes require the bearer token. First create a proposal with the exact goal you intend to approve:

~~~powershell
$headers = @{ Authorization = "Bearer $env:HF_ORCHESTRATOR_BEARER_TOKEN" }
$goal = 'Review the local Unified Field architecture and report three evidence-backed improvements.'
$proposal = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18797/api/tasks' -Headers $headers -ContentType 'application/json' -Body (@{ goal = $goal } | ConvertTo-Json)
$taskId = $proposal.task.id
$taskId
~~~

Review the exact goal. Then run the launcher's explicit task-approval mode:

~~~powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1 -ApproveTaskId $taskId -ApprovalGoal $goal -ApprovalReason 'I reviewed this exact task and authorize its local analysis.'
~~~

The helper requires you to type APPROVE. It computes the goal hash locally, creates a short-lived HMAC signature using the session key, and submits the task ID, goal hash, and signed evidence over loopback with bearer authentication. Do not fabricate evidence, reuse it for another task, or commit it. The verifier checks the signature and task binding again immediately before execution.

Only after the approval response confirms approved, run the task:

~~~powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$taskId/run" -Headers $headers -ContentType 'application/json' -Body '{}'
Invoke-RestMethod -Uri 'http://127.0.0.1:18797/api/tasks' -Headers $headers
~~~

A completed role run is analysis output, not independent verification, source modification, merge authorization, or deployment approval. The ternary verification state remains ABSTAIN until separate revision-bound evidence is accepted.

## Troubleshooting

- Missing bearer token: provision HF_ORCHESTRATOR_BEARER_TOKEN in the current PowerShell session using the commands above.
- Invalid approval key: HF_APPROVAL_HMAC_KEY must be Base64 encoding of exactly 32 random bytes.
- 401 bearer_token_required: send the Authorization: Bearer header to /api/* routes.
- 403 approval_context_mismatch: use the exact task ID and exact original goal text when running the approval mode.
- 403 approval_reverification_failed: create a fresh approval; evidence is task-bound and short-lived (five minutes).
- Ollama unavailable/model missing: start Ollama and run ollama pull qwen2.5:0.5b, or set HF_LOCAL_MODEL to an installed model.
- Port occupied: use -Port 18798, then query that port for health and roster.
- Never expose port 18797 to a LAN or public internet. The coordinator is loopback-only.
