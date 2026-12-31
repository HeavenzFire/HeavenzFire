[CmdletBinding()]
param([switch]$EnableBillableRequests)
$ErrorActionPreference = 'Stop'
$store = Join-Path $env:LOCALAPPDATA 'HeavenzFire\OnlineInference'
$configPath = Join-Path $store 'config.json'
if (!(Test-Path $configPath)) { throw 'ONLINE_INFERENCE_NOT_CONFIGURED_RUN_CONFIGURE_SCRIPT' }
$config = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
function Read-DpapiSecret([string]$Name) {
  $path = Join-Path $store $Name
  if (!(Test-Path $path)) { throw ('DPAPI_SECRET_MISSING:' + $Name) }
  $cipher = Get-Content -Raw -LiteralPath $path
  $secure = ConvertTo-SecureString -String $cipher
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose(); $cipher = $null }
}
if ($env:HF_EGRESS_STRICT_LOCAL_ONLY -eq 'true') { throw 'REMOTE_PROVIDER_BLOCKED_BY_STRICT_LOCAL_ONLY_POLICY' }
$key = Read-DpapiSecret 'provider-key.dpapi'
$token = Read-DpapiSecret 'gateway-token.dpapi'
$env:HF_ONLINE_PROVIDER = [string]$config.provider
$env:HF_ONLINE_PROVIDER_BASE_URL = [string]$config.baseUrl
$env:HF_ONLINE_PROVIDER_MODEL = [string]$config.model
$env:HF_ONLINE_PROVIDER_KEY_ENV = [string]$config.credentialEnv
$env:HF_ONLINE_PROVIDER_API_KEY = $key
$env:HF_ONLINE_GATEWAY_TOKEN = $token
$env:HF_ONLINE_MAX_REQUESTS = [string]$config.maxRequests
$env:HF_ONLINE_MAX_CONCURRENT = [string]$config.maxConcurrent
$env:HF_ONLINE_ENABLE_BILLABLE_REQUESTS = if ($EnableBillableRequests) { 'true' } else { 'false' }
$env:HF_ONLINE_PORT = '11830'
$env:HF_GATEWAY_URL = 'http://127.0.0.1:11830'
$env:HF_GATEWAY_API_KEY = $token
$env:HF_GATEWAY_MODEL = [string]$config.model
$env:HF_GATEWAY_PROVIDER = 'gemini'
$env:HF_GATEWAY_TRANSPORT = 'loopback'
$env:HF_ORCHESTRATOR_PROVIDER = 'heavenzfire-api'
$server = Join-Path $PSScriptRoot 'server.cjs'
try {
  & node $server
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
finally {
  foreach ($name in @('HF_ONLINE_PROVIDER_API_KEY','HF_ONLINE_GATEWAY_TOKEN','HF_GATEWAY_API_KEY')) { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
  $key = $null; $token = $null
}