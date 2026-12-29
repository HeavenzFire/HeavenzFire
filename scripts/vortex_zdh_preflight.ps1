# VORTEX ZDH preflight — read-only except test-process cache suppression.
# Requires: Windows PowerShell 5.1+, Git, Python 3.10+, Ollama running locally.
# Does NOT create receipts, upload data, call Cloudflare, apply Supabase migrations,
# change Git state, install packages, or print credentials.

$ErrorActionPreference = 'Stop'
$ExpectedBranch = 'feat/first-green-receipt'
$OllamaBase = 'http://127.0.0.1:11434'
$Model = 'qwen2.5:0.5b'
$Passed = 0
$Failed = 0

function Pass([string]$Name) {
    $script:Passed++
    Write-Host ("PASS  {0}" -f $Name) -ForegroundColor Green
}
function Stop-Preflight([string]$Name) {
    $script:Failed++
    Write-Host ("BLOCK {0}" -f $Name) -ForegroundColor Yellow
    Write-Host ("RESULT passed={0} failed={1}" -f $script:Passed,$script:Failed)
    exit 1
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-Preflight 'Git is unavailable' }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Stop-Preflight 'Python is unavailable' }

$Branch = (& git branch --show-current 2>$null)
if ($LASTEXITCODE -ne 0 -or $Branch.Trim() -ne $ExpectedBranch) {
    Stop-Preflight ("Expected branch {0}; found {1}" -f $ExpectedBranch,$Branch)
}
Pass ("branch=" + $Branch.Trim())

$Status = @(& git status --porcelain 2>$null)
if ($LASTEXITCODE -ne 0 -or $Status.Count -gt 0) { Stop-Preflight 'Working tree is not clean' }
Pass 'working-tree-clean'

$Head = (& git rev-parse HEAD 2>$null).Trim()
if ($LASTEXITCODE -ne 0) { Stop-Preflight 'Unable to read Git HEAD' }
Write-Host ("HEAD {0}" -f $Head)

try {
    $Tags = Invoke-RestMethod -Uri ($OllamaBase + '/api/tags') -Method Get -TimeoutSec 5
} catch {
    Stop-Preflight 'Ollama is not reachable at 127.0.0.1:11434'
}
$ModelFound = @($Tags.models | Where-Object { $_.name -eq $Model -or $_.name -like ($Model + ':*') }).Count -gt 0
if (-not $ModelFound) { Stop-Preflight ("Required local model is not installed: " + $Model) }
Pass ("ollama-model-present=" + $Model)

$Body = @{
    model = $Model
    messages = @(@{ role = 'user'; content = 'Reply exactly: VORTEX_PING_OK' })
    stream = $false
} | ConvertTo-Json -Depth 8 -Compress
try {
    $Inference = Invoke-RestMethod -Uri ($OllamaBase + '/api/chat') -Method Post -ContentType 'application/json' -Body $Body -TimeoutSec 45
} catch {
    Stop-Preflight 'Local Ollama inference request failed'
}
$Reply = [string]$Inference.message.content
if ($Reply.Trim() -ne 'VORTEX_PING_OK') { Stop-Preflight 'Local model returned an unexpected inference response' }
Pass 'actual-local-inference=VORTEX_PING_OK'

$Compile = @'
from pathlib import Path
p = Path("scripts/vortex_verify.py")
compile(p.read_text(encoding="utf-8"), str(p), "exec")
print("PY_COMPILE_OK")
'@
$Compile | python -B -
if ($LASTEXITCODE -ne 0) { Stop-Preflight 'Verifier compile check failed' }
Pass 'verifier-compiles'

$env:PYTHONDONTWRITEBYTECODE = '1'
python -B -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { Stop-Preflight 'Acceptance test suite failed' }
Pass 'acceptance-suite'

Write-Host ''
Write-Host ("RESULT passed={0} failed={1}" -f $Passed,$Failed)
Write-Host 'LOCAL_PREFLIGHT_ONLY'
Write-Host 'No receipt created. No Cloudflare request made. No Supabase migration applied.'
Write-Host 'A real green receipt still requires deployed receipt routes and an acknowledged ledger write.'
exit 0
