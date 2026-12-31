[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$store = Join-Path $env:LOCALAPPDATA 'HeavenzFire\OnlineInference'
$config = Get-Content -Raw -LiteralPath (Join-Path $store 'config.json') | ConvertFrom-Json
if ($env:HF_EGRESS_STRICT_LOCAL_ONLY -eq 'true') { throw 'REMOTE_PROVIDER_BLOCKED_BY_STRICT_LOCAL_ONLY_POLICY' }
if (!$env:HF_ORCHESTRATOR_BEARER_TOKEN) { throw 'HF_ORCHESTRATOR_BEARER_TOKEN_NOT_CONFIGURED' }
if (!$env:HF_APPROVAL_PUBLIC_KEY_FILE -and !$env:HF_APPROVAL_HMAC_KEY) { throw 'HF_APPROVAL_PUBLIC_KEY_FILE_OR_HF_APPROVAL_HMAC_KEY_NOT_CONFIGURED' }
$cipher = Get-Content -Raw -LiteralPath (Join-Path $store 'gateway-token.dpapi')
$secure = ConvertTo-SecureString -String $cipher
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose(); $cipher = $null }
$env:HF_ORCHESTRATOR_PROVIDER = 'heavenzfire-api'
$env:HF_GATEWAY_URL = 'http://127.0.0.1:11830'
$env:HF_GATEWAY_TRANSPORT = 'loopback'
$env:HF_GATEWAY_PROVIDER = 'gemini'
$env:HF_GATEWAY_MODEL = [string]$config.model
$env:HF_GATEWAY_API_KEY = $token
try {
  $orchestrator = Join-Path $PSScriptRoot '..\LocalOrchestrator\orchestrator.cjs'
  & node $orchestrator
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally { [Environment]::SetEnvironmentVariable('HF_GATEWAY_API_KEY',$null,'Process'); $token = $null }