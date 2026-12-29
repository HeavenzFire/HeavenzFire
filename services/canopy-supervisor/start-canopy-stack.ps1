[CmdletBinding()]
param([string]$Namespace = '')
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$localAppData = $env:LOCALAPPDATA
if (-not $localAppData) { $localAppData = Join-Path $env:USERPROFILE 'AppData\Local' }
$namespace = if ($Namespace) { $Namespace } elseif ($env:HF_CANOPY_NAMESPACE) { $env:HF_CANOPY_NAMESPACE } else { 'default' }
if ($namespace -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$') { throw 'invalid_state_namespace' }
$stateRoot = Join-Path $localAppData 'HeavenzFire\Canopy'
$rootkeeperState = Join-Path $localAppData 'HeavenzFire\Rootkeeper'
if ($namespace -ne 'default') {
  $stateRoot = Join-Path $stateRoot $namespace
  $rootkeeperState = Join-Path $rootkeeperState $namespace
}
$env:HF_CANOPY_NAMESPACE = $namespace
$secretRoot = Join-Path $stateRoot 'secrets'
$logRoot = Join-Path $stateRoot 'logs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$ollama = Join-Path $localAppData 'Programs\Ollama\ollama.exe'
New-Item -ItemType Directory -Force -Path $secretRoot,$logRoot,$rootkeeperState | Out-Null
Start-Transcript -Path (Join-Path $logRoot 'stack-launch.transcript.log') -Append | Out-Null
Add-Type -AssemblyName System.Security

function Get-OrCreateDpapiSecret([string]$Name) {
  $file = Join-Path $secretRoot ($Name + '.dpapi')
  if (Test-Path -LiteralPath $file) {
    $cipher = [System.IO.File]::ReadAllBytes($file)
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $plain = [System.Text.Encoding]::UTF8.GetString($plainBytes) }
    finally { [Array]::Clear($cipher,0,$cipher.Length); [Array]::Clear($plainBytes,0,$plainBytes.Length) }
    if ($Name -ne 'approval-hmac') { return $plain }
    try {
      $decoded = [Convert]::FromBase64String($plain)
      if ($decoded.Length -eq 32) { [Array]::Clear($decoded,0,$decoded.Length); return $plain }
      [Array]::Clear($decoded,0,$decoded.Length)
    } catch {}
    Remove-Item -LiteralPath $file -Force
    $plain = $null
  }
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  if ($Name -eq 'approval-hmac') { $plain = [Convert]::ToBase64String($bytes) }
  else { $plain = [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant() }
  [Array]::Clear($bytes,0,$bytes.Length)
  $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($plain)
  $cipher = [System.Security.Cryptography.ProtectedData]::Protect($plainBytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  try { [System.IO.File]::WriteAllBytes($file,$cipher); return $plain }
  finally {
    [Array]::Clear($plainBytes,0,$plainBytes.Length)
    [Array]::Clear($cipher,0,$cipher.Length)
    $plain = $null
  }
}

function Get-Listener([int]$Port) {
  Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
}
function Wait-Listener([int]$Port,[int]$TimeoutSeconds = 15) {
  for ($i=0; $i -lt $TimeoutSeconds; $i++) {
    $listener = Get-Listener $Port
    if ($listener) { return $listener }
    Start-Sleep -Seconds 1
  }
  throw "service_did_not_listen_on_$Port"
}
function Start-Guardian([int]$Port,[string]$ScriptPath) {
  $existing = Get-Listener $Port
  $leaf = Split-Path $ScriptPath -Leaf
  if ($existing) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing.OwningProcess)"
    if (-not $owner -or $owner.Name -ne 'node.exe' -or ($owner.ExecutablePath -and $owner.ExecutablePath -ne $node) -or ($owner.CommandLine -and $owner.CommandLine -notlike "*$ScriptPath*" -and $owner.CommandLine -notlike "*$leaf*")) {
      throw "port_$($Port)_owned_by_unrecognized_process"
    }
    try {
      $health = Invoke-RestMethod ("http://127.0.0.1:{0}/health" -f $Port) -TimeoutSec 2
      if ($health.ok -eq $true) { return [int]$existing.OwningProcess }
    } catch {}
    Stop-Process -Id ([int]$existing.OwningProcess) -Force
    for ($i=0; $i -lt 10 -and (Get-Listener $Port); $i++) { Start-Sleep -Milliseconds 300 }
    if (Get-Listener $Port) { throw "guardian_port_$($Port)_did_not_release" }
  }
  $stdout = Join-Path $logRoot 'guardian.out.log'
  $stderr = Join-Path $logRoot 'guardian.err.log'
  $p = Start-Process -FilePath $node -ArgumentList @($ScriptPath,'--serve') -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $listener = Wait-Listener $Port 15
  if ([int]$listener.OwningProcess -ne $p.Id) { throw 'guardian_listener_owner_mismatch' }
  return [int]$p.Id
}
function Wait-Health([string]$Url,[int]$TimeoutSeconds = 30,[bool]$RequireHealthy = $false) {
  for ($i=0; $i -lt $TimeoutSeconds; $i++) {
    try {
      $response = Invoke-RestMethod -Uri $Url -TimeoutSec 2
      $ok = ($null -eq $response.ok -or $response.ok -eq $true)
      $healthy = (-not $RequireHealthy -or $response.healthy -eq $true)
      if ($ok -and $healthy) { return $response }
    } catch {}
    Start-Sleep -Seconds 1
  }
  throw "health_timeout_$Url"
}

# Secrets are generated once and stored only as Windows DPAPI CurrentUser ciphertext.
$env:HF_PEERLINK_TOKEN = Get-OrCreateDpapiSecret 'peerlink-token'
$env:HF_ORCHESTRATOR_BEARER_TOKEN = Get-OrCreateDpapiSecret 'orchestrator-bearer'
$env:HF_APPROVAL_HMAC_KEY = Get-OrCreateDpapiSecret 'approval-hmac'

# All listeners remain loopback-only. Child services receive only their own required secret.
$env:HF_CANOPY_REPO_ROOT = $repoRoot
$env:HF_CANOPY_STATE_DIR = $stateRoot
$env:HF_CANOPY_PORT = '18992'
$env:HF_CANOPY_INTERVAL_MS = '15000'
$env:HF_CANOPY_REPO_ROOT = $repoRoot
$env:HF_CANOPY_GUARDIAN_PORT = '18994'
$env:HF_CANOPY_GUARDIAN_INTERVAL_MS = '2000'
$env:HF_CANOPY_GUARDIAN_PORT = '18994'
$env:HF_CANOPY_GUARDIAN_INTERVAL_MS = '2000'
$env:HF_ROOTKEEPER_STATE_DIR = $rootkeeperState
$env:HF_ROOTKEEPER_PORT = '18993'
$env:HF_ROOTKEEPER_INTERVAL_MS = '60000'
Remove-Item Env:HF_CANOPY_GUARDIAN_SPECS -ErrorAction SilentlyContinue

if (-not (Get-Listener 11434)) {
  if (-not (Test-Path -LiteralPath $ollama)) { throw 'ollama_executable_not_found' }
  $ollamaLog = Join-Path $logRoot 'ollama.out.log'
  $ollamaErr = Join-Path $logRoot 'ollama.err.log'
  Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden -RedirectStandardOutput $ollamaLog -RedirectStandardError $ollamaErr | Out-Null
  Wait-Listener 11434 | Out-Null
} else {
  $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$((Get-Listener 11434).OwningProcess)"
  if ($owner.Name -ne 'ollama.exe') { throw 'port_11434_owned_by_unrecognized_process' }
}

$guardianScript = Join-Path $PSScriptRoot 'guardian.cjs'
$guardianPid = Start-Guardian 18994 $guardianScript
$ollamaHealth = Wait-Health 'http://127.0.0.1:11434/api/tags' 20 $false
$peerlinkHealth = Wait-Health 'http://127.0.0.1:18990/health' 30 $false
$orchestratorHealth = Wait-Health 'http://127.0.0.1:18797/health' 30 $false
$rootkeeperHealth = Wait-Health 'http://127.0.0.1:18993/health' 35 $true
$guardianHealth = Wait-Health 'http://127.0.0.1:18994/health' 45 $true
$canopyHealth = Wait-Health 'http://127.0.0.1:18992/health' 45 $true
$guardianSnapshot = Invoke-RestMethod 'http://127.0.0.1:18994/snapshot' -TimeoutSec 5
$pidById = @{}
foreach ($service in $guardianSnapshot.services) { $pidById[$service.id] = $service.pid }

[pscustomobject]@{
  localOnly = $true
  secrets = 'DPAPI CurrentUser ciphertext; plaintext not written to disk'
  ollama = [pscustomobject]@{ state='UP'; modelCount=@($ollamaHealth.models).Count }
  guardian = [pscustomobject]@{ state='UP'; pid=$guardianPid; managed=$guardianSnapshot.counts.total; up=$guardianSnapshot.counts.up }
  peerlink = [pscustomobject]@{ state='UP'; pid=$pidById['peerlink']; peers=$peerlinkHealth.peers_online; queued=$peerlinkHealth.queued_tasks }
  orchestrator = [pscustomobject]@{ state='UP'; pid=$pidById['orchestrator']; agents=$orchestratorHealth.agentRoles; activeRuns=$orchestratorHealth.activeRuns }
  rootkeeper = [pscustomobject]@{ state='UP'; pid=$pidById['rootkeeper']; objects=$rootkeeperHealth.objects; manifestValid=$rootkeeperHealth.manifestValid }
  canopy = [pscustomobject]@{ state='UP'; pid=$pidById['canopy']; checkedAt=$canopyHealth.checkedAt; ledgerValid=$canopyHealth.ledgerValid }
} | ConvertTo-Json -Depth 5
Stop-Transcript | Out-Null) { throw 'invalid_state_namespace' }
$stateRoot = Join-Path $localAppData 'HeavenzFire\Canopy'
$rootkeeperState = Join-Path $localAppData 'HeavenzFire\Rootkeeper'
if ($namespace -ne 'default') {
  $stateRoot = Join-Path $stateRoot $namespace
  $rootkeeperState = Join-Path $rootkeeperState $namespace
}
$env:HF_CANOPY_NAMESPACE = $namespace
$secretRoot = Join-Path $stateRoot 'secrets'
$logRoot = Join-Path $stateRoot 'logs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$ollama = Join-Path $localAppData 'Programs\Ollama\ollama.exe'
New-Item -ItemType Directory -Force -Path $secretRoot,$logRoot,$rootkeeperState | Out-Null
Start-Transcript -Path (Join-Path $logRoot 'stack-launch.transcript.log') -Append | Out-Null
Add-Type -AssemblyName System.Security

function Get-OrCreateDpapiSecret([string]$Name) {
  $file = Join-Path $secretRoot ($Name + '.dpapi')
  if (Test-Path -LiteralPath $file) {
    $cipher = [System.IO.File]::ReadAllBytes($file)
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $plain = [System.Text.Encoding]::UTF8.GetString($plainBytes) }
    finally { [Array]::Clear($cipher,0,$cipher.Length); [Array]::Clear($plainBytes,0,$plainBytes.Length) }
    if ($Name -ne 'approval-hmac') { return $plain }
    try {
      $decoded = [Convert]::FromBase64String($plain)
      if ($decoded.Length -eq 32) { [Array]::Clear($decoded,0,$decoded.Length); return $plain }
      [Array]::Clear($decoded,0,$decoded.Length)
    } catch {}
    Remove-Item -LiteralPath $file -Force
    $plain = $null
  }
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  if ($Name -eq 'approval-hmac') { $plain = [Convert]::ToBase64String($bytes) }
  else { $plain = [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant() }
  [Array]::Clear($bytes,0,$bytes.Length)
  $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($plain)
  $cipher = [System.Security.Cryptography.ProtectedData]::Protect($plainBytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  try { [System.IO.File]::WriteAllBytes($file,$cipher); return $plain }
  finally {
    [Array]::Clear($plainBytes,0,$plainBytes.Length)
    [Array]::Clear($cipher,0,$cipher.Length)
    $plain = $null
  }
}

function Get-Listener([int]$Port) {
  Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
}
function Wait-Listener([int]$Port,[int]$TimeoutSeconds = 15) {
  for ($i=0; $i -lt $TimeoutSeconds; $i++) {
    $listener = Get-Listener $Port
    if ($listener) { return $listener }
    Start-Sleep -Seconds 1
  }
  throw "service_did_not_listen_on_$Port"
}
function Start-Guardian([int]$Port,[string]$ScriptPath) {
  $existing = Get-Listener $Port
  $leaf = Split-Path $ScriptPath -Leaf
  if ($existing) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing.OwningProcess)"
    if (-not $owner -or $owner.Name -ne 'node.exe' -or ($owner.ExecutablePath -and $owner.ExecutablePath -ne $node) -or ($owner.CommandLine -and $owner.CommandLine -notlike "*$ScriptPath*" -and $owner.CommandLine -notlike "*$leaf*")) {
      throw "port_$($Port)_owned_by_unrecognized_process"
    }
    try {
      $health = Invoke-RestMethod ("http://127.0.0.1:{0}/health" -f $Port) -TimeoutSec 2
      if ($health.ok -eq $true) { return [int]$existing.OwningProcess }
    } catch {}
    Stop-Process -Id ([int]$existing.OwningProcess) -Force
    for ($i=0; $i -lt 10 -and (Get-Listener $Port); $i++) { Start-Sleep -Milliseconds 300 }
    if (Get-Listener $Port) { throw "guardian_port_$($Port)_did_not_release" }
  }
  $stdout = Join-Path $logRoot 'guardian.out.log'
  $stderr = Join-Path $logRoot 'guardian.err.log'
  $p = Start-Process -FilePath $node -ArgumentList @($ScriptPath,'--serve') -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $listener = Wait-Listener $Port 15
  if ([int]$listener.OwningProcess -ne $p.Id) { throw 'guardian_listener_owner_mismatch' }
  return [int]$p.Id
}
function Wait-Health([string]$Url,[int]$TimeoutSeconds = 30,[bool]$RequireHealthy = $false) {
  for ($i=0; $i -lt $TimeoutSeconds; $i++) {
    try {
      $response = Invoke-RestMethod -Uri $Url -TimeoutSec 2
      $ok = ($null -eq $response.ok -or $response.ok -eq $true)
      $healthy = (-not $RequireHealthy -or $response.healthy -eq $true)
      if ($ok -and $healthy) { return $response }
    } catch {}
    Start-Sleep -Seconds 1
  }
  throw "health_timeout_$Url"
}

# Secrets are generated once and stored only as Windows DPAPI CurrentUser ciphertext.
$env:HF_PEERLINK_TOKEN = Get-OrCreateDpapiSecret 'peerlink-token'
$env:HF_ORCHESTRATOR_BEARER_TOKEN = Get-OrCreateDpapiSecret 'orchestrator-bearer'
$env:HF_APPROVAL_HMAC_KEY = Get-OrCreateDpapiSecret 'approval-hmac'

# All listeners remain loopback-only. Child services receive only their own required secret.
$env:HF_CANOPY_REPO_ROOT = $repoRoot
$env:HF_CANOPY_STATE_DIR = $stateRoot
$env:HF_CANOPY_PORT = '18992'
$env:HF_CANOPY_INTERVAL_MS = '15000'
$env:HF_CANOPY_REPO_ROOT = $repoRoot
$env:HF_CANOPY_GUARDIAN_PORT = '18994'
$env:HF_CANOPY_GUARDIAN_INTERVAL_MS = '2000'
$env:HF_CANOPY_GUARDIAN_PORT = '18994'
$env:HF_CANOPY_GUARDIAN_INTERVAL_MS = '2000'
$env:HF_ROOTKEEPER_STATE_DIR = $rootkeeperState
$env:HF_ROOTKEEPER_PORT = '18993'
$env:HF_ROOTKEEPER_INTERVAL_MS = '60000'
Remove-Item Env:HF_CANOPY_GUARDIAN_SPECS -ErrorAction SilentlyContinue

if (-not (Get-Listener 11434)) {
  if (-not (Test-Path -LiteralPath $ollama)) { throw 'ollama_executable_not_found' }
  $ollamaLog = Join-Path $logRoot 'ollama.out.log'
  $ollamaErr = Join-Path $logRoot 'ollama.err.log'
  Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden -RedirectStandardOutput $ollamaLog -RedirectStandardError $ollamaErr | Out-Null
  Wait-Listener 11434 | Out-Null
} else {
  $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$((Get-Listener 11434).OwningProcess)"
  if ($owner.Name -ne 'ollama.exe') { throw 'port_11434_owned_by_unrecognized_process' }
}

$guardianScript = Join-Path $PSScriptRoot 'guardian.cjs'
$guardianPid = Start-Guardian 18994 $guardianScript
$ollamaHealth = Wait-Health 'http://127.0.0.1:11434/api/tags' 20 $false
$peerlinkHealth = Wait-Health 'http://127.0.0.1:18990/health' 30 $false
$orchestratorHealth = Wait-Health 'http://127.0.0.1:18797/health' 30 $false
$rootkeeperHealth = Wait-Health 'http://127.0.0.1:18993/health' 35 $true
$guardianHealth = Wait-Health 'http://127.0.0.1:18994/health' 45 $true
$canopyHealth = Wait-Health 'http://127.0.0.1:18992/health' 45 $true
$guardianSnapshot = Invoke-RestMethod 'http://127.0.0.1:18994/snapshot' -TimeoutSec 5
$pidById = @{}
foreach ($service in $guardianSnapshot.services) { $pidById[$service.id] = $service.pid }

[pscustomobject]@{
  localOnly = $true
  secrets = 'DPAPI CurrentUser ciphertext; plaintext not written to disk'
  ollama = [pscustomobject]@{ state='UP'; modelCount=@($ollamaHealth.models).Count }
  guardian = [pscustomobject]@{ state='UP'; pid=$guardianPid; managed=$guardianSnapshot.counts.total; up=$guardianSnapshot.counts.up }
  peerlink = [pscustomobject]@{ state='UP'; pid=$pidById['peerlink']; peers=$peerlinkHealth.peers_online; queued=$peerlinkHealth.queued_tasks }
  orchestrator = [pscustomobject]@{ state='UP'; pid=$pidById['orchestrator']; agents=$orchestratorHealth.agentRoles; activeRuns=$orchestratorHealth.activeRuns }
  rootkeeper = [pscustomobject]@{ state='UP'; pid=$pidById['rootkeeper']; objects=$rootkeeperHealth.objects; manifestValid=$rootkeeperHealth.manifestValid }
  canopy = [pscustomobject]@{ state='UP'; pid=$pidById['canopy']; checkedAt=$canopyHealth.checkedAt; ledgerValid=$canopyHealth.ledgerValid }
} | ConvertTo-Json -Depth 5
Stop-Transcript | Out-Null