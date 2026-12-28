[CmdletBinding()]
param([switch]$Foreground)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'peerlink-windows.cjs'
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 18+ is required. Install Node.js, then rerun this launcher.' }

$Version = (& node --version).Trim()
if ($Version -notmatch '^v(18|19|2[0-9])\.') { throw "Node.js 18 or later is required. Detected: $Version" }
if (-not (Test-Path -LiteralPath $Entry)) { throw "Bridge entrypoint not found: $Entry" }

$PeerPort = if ($env:HF_PEERLINK_PORT) { [int]$env:HF_PEERLINK_PORT } else { 18990 }
$OrchestratorPort = if ($env:HF_ORCHESTRATOR_PORT) { [int]$env:HF_ORCHESTRATOR_PORT } else { 18797 }
$RuntimeUrl = if ($env:HF_PEERLINK_INFERENCE_URL) { $env:HF_PEERLINK_INFERENCE_URL } else { 'http://127.0.0.1:11434' }
$ModelWasSpecified = [bool]($env:HF_PEERLINK_MODEL -or $env:HF_LOCAL_MODEL)
$Model = if ($env:HF_PEERLINK_MODEL) { $env:HF_PEERLINK_MODEL } elseif ($env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL } else { 'heavenzfire-runtime:latest' }

$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$PeerTokenFile = Join-Path $StateDir 'peerlink-token.dpapi'
$OriginalPeerLinkToken = $env:HF_PEERLINK_TOKEN
$OriginalOrchestratorBearerToken = $env:HF_ORCHESTRATOR_BEARER_TOKEN
$OriginalApprovalHmacKey = $env:HF_APPROVAL_HMAC_KEY
$CanopySecretRoot = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Canopy\secrets'

function Get-ExistingDpapiSecret([string]$Name,[string]$File) {
    if (-not (Test-Path -LiteralPath $File)) { return $null }
    $Cipher = [IO.File]::ReadAllBytes($File)
    try {
        $PlainBytes = [Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        try { $Plain = [Text.Encoding]::UTF8.GetString($PlainBytes) }
        finally { [Array]::Clear($PlainBytes,0,$PlainBytes.Length) }
    } finally { [Array]::Clear($Cipher,0,$Cipher.Length) }
    if ($Name -eq 'approval-hmac') {
        try {
            $Decoded = [Convert]::FromBase64String($Plain)
            $Valid = ($Decoded.Length -eq 32)
            [Array]::Clear($Decoded,0,$Decoded.Length)
            if ($Valid) { return $Plain }
        } catch {}
        throw 'existing_approval_hmac_dpapi_secret_invalid; preserved_without_rotation'
    }
    if ($Plain.Length -ne 64 -or $Plain -notmatch '^[a-f0-9]+$') {
        throw ('existing_' + $Name + '_dpapi_secret_invalid; preserved_without_rotation')
    }
    return $Plain
}

if ($env:HF_ORCHESTRATOR_BEARER_TOKEN) {
    if ($env:HF_ORCHESTRATOR_BEARER_TOKEN -notmatch '^[A-Za-z0-9._~-]{32,512}$') { throw 'inherited_orchestrator_bearer_invalid; no secret was changed' }
} else {
    $env:HF_ORCHESTRATOR_BEARER_TOKEN = Get-ExistingDpapiSecret 'orchestrator-bearer' (Join-Path $CanopySecretRoot 'orchestrator-bearer.dpapi')
    if (-not $env:HF_ORCHESTRATOR_BEARER_TOKEN) { throw 'persistent_orchestrator_bearer_missing; no credential was generated' }
}
if ($env:HF_APPROVAL_HMAC_KEY) {
    try {
        $ApprovalBytes = [Convert]::FromBase64String($env:HF_APPROVAL_HMAC_KEY)
        if ($ApprovalBytes.Length -ne 32) { throw 'invalid' }
        [Array]::Clear($ApprovalBytes,0,$ApprovalBytes.Length)
    } catch { throw 'inherited_approval_hmac_invalid; no secret was changed' }
} else {
    $env:HF_APPROVAL_HMAC_KEY = Get-ExistingDpapiSecret 'approval-hmac' (Join-Path $CanopySecretRoot 'approval-hmac.dpapi')
    if (-not $env:HF_APPROVAL_HMAC_KEY) { throw 'persistent_approval_hmac_missing; no credential was generated' }
}
$PeerAlreadyUp = $false
$OrchestratorAlreadyUp = $false
try {
    $PeerHealth = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 2
    if ($PeerHealth.service -eq 'heavenzfire-peerlink-hub') { $PeerAlreadyUp = $true }
    else { throw "Port $PeerPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}
try {
    $OrchestratorHealth = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 2
    if ($OrchestratorHealth.service -eq 'heavenzfire-local-16-agent-orchestrator') { $OrchestratorAlreadyUp = $true }
    else { throw "Port $OrchestratorPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}

if ($PeerAlreadyUp -and $OrchestratorAlreadyUp) {
    if ($PeerHealth.peers_online -lt 1 -or $OrchestratorHealth.authConfigured -ne $true -or $OrchestratorHealth.approvalVerifierConfigured -ne $true) {
        throw 'Existing bridge lacks a live worker or authenticated approval controls; services were left untouched.'
    }
    if (Test-Path -LiteralPath $PeerTokenFile) {
        Write-Host 'HeavenzFire Bridge is already running with a DPAPI-persisted PeerLink token.' -ForegroundColor Green
        exit 0
    }
    throw 'Bridge is already running with an ephemeral process-only token. Stop that bridge process, then rerun this launcher to establish a DPAPI-persisted token before onboarding remote workers.'
}
if ($PeerAlreadyUp -or $OrchestratorAlreadyUp) {
    throw 'Only part of the bridge is running. Inspect the existing service before restarting; this launcher will not kill or replace it.'
}

$Runtime = [Uri]$RuntimeUrl
if ($Runtime.Host -in @('127.0.0.1', 'localhost', '::1') -and $Runtime.Port -eq 11434) {
    try { $Tags = Invoke-RestMethod -Uri ($RuntimeUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 }
    catch { throw "Local Ollama is not responding at $RuntimeUrl. Start Ollama or set HF_PEERLINK_INFERENCE_URL to your local OpenAI-compatible inference endpoint." }
    $Installed = @($Tags.models | ForEach-Object { if ($_.name) { $_.name } elseif ($_.model) { $_.model } } | Where-Object { $_ })
    if ($Installed -notcontains $Model) {
        if (-not $ModelWasSpecified -and $Installed.Count -gt 0) {
            $Model = $Installed[0]
            Write-Host "Auto-selected installed Ollama model: $Model" -ForegroundColor Green
        } elseif ($Installed.Count -eq 0) {
            throw 'Ollama is running but has no installed models. Install a model, then launch the bridge again.'
        } else {
            throw "Configured model '$Model' is not installed. Set HF_PEERLINK_MODEL to one of: $($Installed -join ', ')"
        }
    }
}

Add-Type -AssemblyName System.Security
if (Test-Path -LiteralPath $PeerTokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
    $TokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $env:HF_PEERLINK_TOKEN = [Text.Encoding]::UTF8.GetString($TokenBytes) }
    finally {
        [Array]::Clear($TokenBytes, 0, $TokenBytes.Length)
        [Array]::Clear($Encrypted, 0, $Encrypted.Length)
    }
} else {
    $Random = New-Object byte[] 32
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Random) } finally { $Rng.Dispose() }
    $Token = ([BitConverter]::ToString($Random)).Replace('-', '').ToLowerInvariant()
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $PeerTokenFile -NoNewline
        $env:HF_PEERLINK_TOKEN = $Token
    } finally {
        [Array]::Clear($Random, 0, $Random.Length)
        [Array]::Clear($Plain, 0, $Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted, 0, $Encrypted.Length) }
        $Token = $null
    }
}
if (-not $env:HF_PEERLINK_TOKEN -or $env:HF_PEERLINK_TOKEN.Length -lt 32) {
    throw 'Unable to load a valid DPAPI-protected PeerLink token.'
}

$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = [string]$PeerPort
$env:HF_PEERLINK_INFERENCE_URL = $RuntimeUrl
$env:HF_PEERLINK_MODEL = $Model
$env:HF_PEERLINK_PEER_ID = 'windows-' + ($env:COMPUTERNAME -replace '[^A-Za-z0-9._-]', '-')
$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$env:HF_PEERLINK_JOURNAL = Join-Path $StateDir 'peerlink-events.jsonl'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$OrchestratorPort
$env:HF_ORCHESTRATOR_PROVIDER = 'peerlink'
$env:HF_LOCAL_MODEL = $Model
$env:HF_TASK_LEDGER_PATH = Join-Path $StateDir 'tasks.jsonl'

$LogDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$Stdout = Join-Path $LogDir 'bridge.stdout.log'
$Stderr = Join-Path $LogDir 'bridge.stderr.log'

Write-Host 'Launching HeavenzFire Bridge...' -ForegroundColor Cyan
Write-Host "PeerLink:     http://127.0.0.1:$PeerPort"
Write-Host "Orchestrator: http://127.0.0.1:$OrchestratorPort"
Write-Host "Inference:    $RuntimeUrl"
Write-Host "Model:        $Model"
Write-Host 'Security: loopback-only; inference.chat capability; no remote shell or filesystem access.'

if ($Foreground) {
    Push-Location $RepoRoot
    try { & node $Entry } finally { Pop-Location; $env:HF_PEERLINK_TOKEN = $OriginalPeerLinkToken; $env:HF_ORCHESTRATOR_BEARER_TOKEN = $OriginalOrchestratorBearerToken; $env:HF_APPROVAL_HMAC_KEY = $OriginalApprovalHmacKey; $Token = $null }
    exit $LASTEXITCODE
}

$Process = Start-Process -FilePath $Node.Source -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr
$env:HF_PEERLINK_TOKEN = $OriginalPeerLinkToken
$env:HF_ORCHESTRATOR_BEARER_TOKEN = $OriginalOrchestratorBearerToken
$env:HF_APPROVAL_HMAC_KEY = $OriginalApprovalHmacKey
$Token = $null

$Ready = $false
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $PeerHealth = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 1
        $OrchestratorHealth = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 1
        if ($PeerHealth.service -eq 'heavenzfire-peerlink-hub' -and
            $PeerHealth.peers_online -ge 1 -and
            $OrchestratorHealth.service -eq 'heavenzfire-local-16-agent-orchestrator' -and
            $OrchestratorHealth.provider -eq 'peerlink' -and
            $OrchestratorHealth.authConfigured -eq $true -and
            $OrchestratorHealth.approvalVerifierConfigured -eq $true) {
            $Ready = $true
            break
        }
    } catch {}
    if ($Process.HasExited) { break }
}

if (-not $Ready) {
    $ErrorTail = if (Test-Path $Stderr) { Get-Content $Stderr -Tail 30 } else { @() }
    Write-Host 'Bridge did not pass both health checks.' -ForegroundColor Red
    if ($ErrorTail) { $ErrorTail | ForEach-Object { Write-Host $_ } }
    Write-Host "Logs: $Stdout ; $Stderr"
    if ($Process.HasExited) { throw "Bridge process exited with code $($Process.ExitCode)." }
    throw 'Bridge startup timed out. Inspect the logs before retrying.'
}

Write-Host '[READY] HeavenzFire Bridge is running.' -ForegroundColor Green
Write-Host "Process ID: $($Process.Id)"
Write-Host "PeerLink health: http://127.0.0.1:$PeerPort/health"
Write-Host "Orchestrator health: http://127.0.0.1:$OrchestratorPort/health"
Write-Host "Logs: $LogDir"
) {
        throw ('existing_' + $Name + '_dpapi_secret_invalid; preserved_without_rotation')
    }
    return $Plain
}

if ($env:HF_ORCHESTRATOR_BEARER_TOKEN) {
    if ($env:HF_ORCHESTRATOR_BEARER_TOKEN -notmatch '^[A-Za-z0-9._~-]{32,512}
$PeerAlreadyUp = $false
$OrchestratorAlreadyUp = $false
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-peerlink-hub') { $PeerAlreadyUp = $true }
    else { throw "Port $PeerPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-local-16-agent-orchestrator') { $OrchestratorAlreadyUp = $true }
    else { throw "Port $OrchestratorPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}

if ($PeerAlreadyUp -and $OrchestratorAlreadyUp) {
    if (Test-Path -LiteralPath $PeerTokenFile) {
        Write-Host 'HeavenzFire Bridge is already running with a DPAPI-persisted PeerLink token.' -ForegroundColor Green
        exit 0
    }
    throw 'Bridge is already running with an ephemeral process-only token. Stop that bridge process, then rerun this launcher to establish a DPAPI-persisted token before onboarding remote workers.'
}
if ($PeerAlreadyUp -or $OrchestratorAlreadyUp) {
    throw 'Only part of the bridge is running. Inspect the existing service before restarting; this launcher will not kill or replace it.'
}

$Runtime = [Uri]$RuntimeUrl
if ($Runtime.Host -in @('127.0.0.1', 'localhost', '::1') -and $Runtime.Port -eq 11434) {
    try { $Tags = Invoke-RestMethod -Uri ($RuntimeUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 }
    catch { throw "Local Ollama is not responding at $RuntimeUrl. Start Ollama or set HF_PEERLINK_INFERENCE_URL to your local OpenAI-compatible inference endpoint." }
    $Installed = @($Tags.models | ForEach-Object { if ($_.name) { $_.name } elseif ($_.model) { $_.model } } | Where-Object { $_ })
    if ($Installed -notcontains $Model) {
        if (-not $ModelWasSpecified -and $Installed.Count -gt 0) {
            $Model = $Installed[0]
            Write-Host "Auto-selected installed Ollama model: $Model" -ForegroundColor Green
        } elseif ($Installed.Count -eq 0) {
            throw 'Ollama is running but has no installed models. Install a model, then launch the bridge again.'
        } else {
            throw "Configured model '$Model' is not installed. Set HF_PEERLINK_MODEL to one of: $($Installed -join ', ')"
        }
    }
}

Add-Type -AssemblyName System.Security
if (Test-Path -LiteralPath $PeerTokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
    $TokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $env:HF_PEERLINK_TOKEN = [Text.Encoding]::UTF8.GetString($TokenBytes) }
    finally {
        [Array]::Clear($TokenBytes, 0, $TokenBytes.Length)
        [Array]::Clear($Encrypted, 0, $Encrypted.Length)
    }
} else {
    $Random = New-Object byte[] 32
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Random) } finally { $Rng.Dispose() }
    $Token = ([BitConverter]::ToString($Random)).Replace('-', '').ToLowerInvariant()
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $PeerTokenFile -NoNewline
        $env:HF_PEERLINK_TOKEN = $Token
    } finally {
        [Array]::Clear($Random, 0, $Random.Length)
        [Array]::Clear($Plain, 0, $Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted, 0, $Encrypted.Length) }
        $Token = $null
    }
}
if (-not $env:HF_PEERLINK_TOKEN -or $env:HF_PEERLINK_TOKEN.Length -lt 32) {
    throw 'Unable to load a valid DPAPI-protected PeerLink token.'
}

$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = [string]$PeerPort
$env:HF_PEERLINK_INFERENCE_URL = $RuntimeUrl
$env:HF_PEERLINK_MODEL = $Model
$env:HF_PEERLINK_PEER_ID = 'windows-' + ($env:COMPUTERNAME -replace '[^A-Za-z0-9._-]', '-')
$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$env:HF_PEERLINK_JOURNAL = Join-Path $StateDir 'peerlink-events.jsonl'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$OrchestratorPort
$env:HF_ORCHESTRATOR_PROVIDER = 'peerlink'
$env:HF_LOCAL_MODEL = $Model
$env:HF_TASK_LEDGER_PATH = Join-Path $StateDir 'tasks.jsonl'

$LogDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$Stdout = Join-Path $LogDir 'bridge.stdout.log'
$Stderr = Join-Path $LogDir 'bridge.stderr.log'

Write-Host 'Launching HeavenzFire Bridge...' -ForegroundColor Cyan
Write-Host "PeerLink:     http://127.0.0.1:$PeerPort"
Write-Host "Orchestrator: http://127.0.0.1:$OrchestratorPort"
Write-Host "Inference:    $RuntimeUrl"
Write-Host "Model:        $Model"
Write-Host 'Security: loopback-only; inference.chat capability; no remote shell or filesystem access.'

if ($Foreground) {
    Push-Location $RepoRoot
    try { & node $Entry } finally { Pop-Location; $env:HF_PEERLINK_TOKEN = $null; $Token = $null }
    exit $LASTEXITCODE
}

$Process = Start-Process -FilePath $Node.Source -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr
$env:HF_PEERLINK_TOKEN = $null
$Token = $null

$Ready = $false
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $PeerHealth = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 1
        $OrchestratorHealth = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 1
        if ($PeerHealth.service -eq 'heavenzfire-peerlink-hub' -and
            $OrchestratorHealth.service -eq 'heavenzfire-local-16-agent-orchestrator' -and
            $OrchestratorHealth.provider -eq 'peerlink') {
            $Ready = $true
            break
        }
    } catch {}
    if ($Process.HasExited) { break }
}

if (-not $Ready) {
    $ErrorTail = if (Test-Path $Stderr) { Get-Content $Stderr -Tail 30 } else { @() }
    Write-Host 'Bridge did not pass both health checks.' -ForegroundColor Red
    if ($ErrorTail) { $ErrorTail | ForEach-Object { Write-Host $_ } }
    Write-Host "Logs: $Stdout ; $Stderr"
    if ($Process.HasExited) { throw "Bridge process exited with code $($Process.ExitCode)." }
    throw 'Bridge startup timed out. Inspect the logs before retrying.'
}

Write-Host '[READY] HeavenzFire Bridge is running.' -ForegroundColor Green
Write-Host "Process ID: $($Process.Id)"
Write-Host "PeerLink health: http://127.0.0.1:$PeerPort/health"
Write-Host "Orchestrator health: http://127.0.0.1:$OrchestratorPort/health"
Write-Host "Logs: $LogDir"
) {
        throw 'inherited_orchestrator_bearer_invalid; no secret was changed'
    }
} else {
    $env:HF_ORCHESTRATOR_BEARER_TOKEN = Get-ExistingDpapiSecret 'orchestrator-bearer' (Join-Path $CanopySecretRoot 'orchestrator-bearer.dpapi')
    if (-not $env:HF_ORCHESTRATOR_BEARER_TOKEN) {
        throw 'persistent_orchestrator_bearer_missing; no credential was generated'
    }
}
if ($env:HF_APPROVAL_HMAC_KEY) {
    try {
        $ApprovalBytes = [Convert]::FromBase64String($env:HF_APPROVAL_HMAC_KEY)
        if ($ApprovalBytes.Length -ne 32) { throw 'invalid' }
        [Array]::Clear($ApprovalBytes,0,$ApprovalBytes.Length)
    } catch {
        throw 'inherited_approval_hmac_invalid; no secret was changed'
    }
} else {
    $env:HF_APPROVAL_HMAC_KEY = Get-ExistingDpapiSecret 'approval-hmac' (Join-Path $CanopySecretRoot 'approval-hmac.dpapi')
    if (-not $env:HF_APPROVAL_HMAC_KEY) {
        throw 'persistent_approval_hmac_missing; no credential was generated'
    }
}

$PeerAlreadyUp = $false
$OrchestratorAlreadyUp = $false
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-peerlink-hub') { $PeerAlreadyUp = $true }
    else { throw "Port $PeerPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-local-16-agent-orchestrator') { $OrchestratorAlreadyUp = $true }
    else { throw "Port $OrchestratorPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}

if ($PeerAlreadyUp -and $OrchestratorAlreadyUp) {
    if (Test-Path -LiteralPath $PeerTokenFile) {
        Write-Host 'HeavenzFire Bridge is already running with a DPAPI-persisted PeerLink token.' -ForegroundColor Green
        exit 0
    }
    throw 'Bridge is already running with an ephemeral process-only token. Stop that bridge process, then rerun this launcher to establish a DPAPI-persisted token before onboarding remote workers.'
}
if ($PeerAlreadyUp -or $OrchestratorAlreadyUp) {
    throw 'Only part of the bridge is running. Inspect the existing service before restarting; this launcher will not kill or replace it.'
}

$Runtime = [Uri]$RuntimeUrl
if ($Runtime.Host -in @('127.0.0.1', 'localhost', '::1') -and $Runtime.Port -eq 11434) {
    try { $Tags = Invoke-RestMethod -Uri ($RuntimeUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 }
    catch { throw "Local Ollama is not responding at $RuntimeUrl. Start Ollama or set HF_PEERLINK_INFERENCE_URL to your local OpenAI-compatible inference endpoint." }
    $Installed = @($Tags.models | ForEach-Object { if ($_.name) { $_.name } elseif ($_.model) { $_.model } } | Where-Object { $_ })
    if ($Installed -notcontains $Model) {
        if (-not $ModelWasSpecified -and $Installed.Count -gt 0) {
            $Model = $Installed[0]
            Write-Host "Auto-selected installed Ollama model: $Model" -ForegroundColor Green
        } elseif ($Installed.Count -eq 0) {
            throw 'Ollama is running but has no installed models. Install a model, then launch the bridge again.'
        } else {
            throw "Configured model '$Model' is not installed. Set HF_PEERLINK_MODEL to one of: $($Installed -join ', ')"
        }
    }
}

Add-Type -AssemblyName System.Security
if (Test-Path -LiteralPath $PeerTokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
    $TokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $env:HF_PEERLINK_TOKEN = [Text.Encoding]::UTF8.GetString($TokenBytes) }
    finally {
        [Array]::Clear($TokenBytes, 0, $TokenBytes.Length)
        [Array]::Clear($Encrypted, 0, $Encrypted.Length)
    }
} else {
    $Random = New-Object byte[] 32
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Random) } finally { $Rng.Dispose() }
    $Token = ([BitConverter]::ToString($Random)).Replace('-', '').ToLowerInvariant()
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $PeerTokenFile -NoNewline
        $env:HF_PEERLINK_TOKEN = $Token
    } finally {
        [Array]::Clear($Random, 0, $Random.Length)
        [Array]::Clear($Plain, 0, $Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted, 0, $Encrypted.Length) }
        $Token = $null
    }
}
if (-not $env:HF_PEERLINK_TOKEN -or $env:HF_PEERLINK_TOKEN.Length -lt 32) {
    throw 'Unable to load a valid DPAPI-protected PeerLink token.'
}

$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = [string]$PeerPort
$env:HF_PEERLINK_INFERENCE_URL = $RuntimeUrl
$env:HF_PEERLINK_MODEL = $Model
$env:HF_PEERLINK_PEER_ID = 'windows-' + ($env:COMPUTERNAME -replace '[^A-Za-z0-9._-]', '-')
$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$env:HF_PEERLINK_JOURNAL = Join-Path $StateDir 'peerlink-events.jsonl'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$OrchestratorPort
$env:HF_ORCHESTRATOR_PROVIDER = 'peerlink'
$env:HF_LOCAL_MODEL = $Model
$env:HF_TASK_LEDGER_PATH = Join-Path $StateDir 'tasks.jsonl'

$LogDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$Stdout = Join-Path $LogDir 'bridge.stdout.log'
$Stderr = Join-Path $LogDir 'bridge.stderr.log'

Write-Host 'Launching HeavenzFire Bridge...' -ForegroundColor Cyan
Write-Host "PeerLink:     http://127.0.0.1:$PeerPort"
Write-Host "Orchestrator: http://127.0.0.1:$OrchestratorPort"
Write-Host "Inference:    $RuntimeUrl"
Write-Host "Model:        $Model"
Write-Host 'Security: loopback-only; inference.chat capability; no remote shell or filesystem access.'

if ($Foreground) {
    Push-Location $RepoRoot
    try { & node $Entry } finally { Pop-Location; $env:HF_PEERLINK_TOKEN = $null; $Token = $null }
    exit $LASTEXITCODE
}

$Process = Start-Process -FilePath $Node.Source -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr
$env:HF_PEERLINK_TOKEN = $null
$Token = $null

$Ready = $false
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $PeerHealth = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 1
        $OrchestratorHealth = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 1
        if ($PeerHealth.service -eq 'heavenzfire-peerlink-hub' -and
            $OrchestratorHealth.service -eq 'heavenzfire-local-16-agent-orchestrator' -and
            $OrchestratorHealth.provider -eq 'peerlink') {
            $Ready = $true
            break
        }
    } catch {}
    if ($Process.HasExited) { break }
}

if (-not $Ready) {
    $ErrorTail = if (Test-Path $Stderr) { Get-Content $Stderr -Tail 30 } else { @() }
    Write-Host 'Bridge did not pass both health checks.' -ForegroundColor Red
    if ($ErrorTail) { $ErrorTail | ForEach-Object { Write-Host $_ } }
    Write-Host "Logs: $Stdout ; $Stderr"
    if ($Process.HasExited) { throw "Bridge process exited with code $($Process.ExitCode)." }
    throw 'Bridge startup timed out. Inspect the logs before retrying.'
}

Write-Host '[READY] HeavenzFire Bridge is running.' -ForegroundColor Green
Write-Host "Process ID: $($Process.Id)"
Write-Host "PeerLink health: http://127.0.0.1:$PeerPort/health"
Write-Host "Orchestrator health: http://127.0.0.1:$OrchestratorPort/health"
Write-Host "Logs: $LogDir"
