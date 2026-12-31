[CmdletBinding()]
param([string]$Model = 'gemini-3.1-flash-lite')
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'DPAPI_CURRENT_USER_REQUIRES_WINDOWS' }
$store = Join-Path $env:LOCALAPPDATA 'HeavenzFire\OnlineInference'
New-Item -ItemType Directory -Force -Path $store | Out-Null
$key = Read-Host 'Paste Gemini API key (input is hidden)' -AsSecureString
if ($key.Length -lt 20) { throw 'PROVIDER_KEY_LENGTH_INVALID' }
$tokenBytes = New-Object byte[] 48
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($tokenBytes)
$token = [BitConverter]::ToString($tokenBytes).Replace('-','').ToLowerInvariant()
$tokenSecure = ConvertTo-SecureString -String $token -AsPlainText -Force
$keyCipher = ConvertFrom-SecureString -SecureString $key
$tokenCipher = ConvertFrom-SecureString -SecureString $tokenSecure
[IO.File]::WriteAllText((Join-Path $store 'provider-key.dpapi'),$keyCipher,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $store 'gateway-token.dpapi'),$tokenCipher,[Text.UTF8Encoding]::new($false))
$config = [ordered]@{
  schema = 'heavenzfire.online-inference.config.v1'
  provider = 'gemini'
  baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai'
  model = $Model
  credentialEnv = 'HF_ONLINE_PROVIDER_API_KEY'
  maxRequests = 1
  maxConcurrent = 1
  maxOutputTokens = 256
  billableRequestsEnabled = $false
}
$configJson = $config | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $store 'config.json'),$configJson,[Text.UTF8Encoding]::new($false))
& icacls.exe $store /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F" 'SYSTEM:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'SECRET_STORE_ACL_HARDENING_FAILED' }
[Array]::Clear($tokenBytes,0,$tokenBytes.Length)
$token = $null; $tokenSecure = $null; $key = $null; $keyCipher = $null; $tokenCipher = $null
Write-Output 'Gemini provider configuration stored with Windows DPAPI CurrentUser protection.'
Write-Output ('Model candidate: ' + $Model)
Write-Output 'Model availability has NOT yet been checked against Google.'
Write-Output 'Billable inference remains disabled. No provider request was sent.'