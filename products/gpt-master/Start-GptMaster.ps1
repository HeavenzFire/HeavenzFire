$ErrorActionPreference = 'Stop'

$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$gateway = Join-Path $PSScriptRoot 'gateway\server.cjs'
$token = [string]$env:HF_GPT_MASTER_TOKEN
$origin = [string]$env:HF_GPT_MASTER_EXTENSION_ORIGIN

if ([System.Text.Encoding]::UTF8.GetByteCount($token) -lt 32) {
    throw 'Set HF_GPT_MASTER_TOKEN to a locally generated value of at least 32 bytes. Do not put it in source control.'
}
if ($origin -notmatch '^chrome-extension://[a-p]{32}$') {
    throw 'Set HF_GPT_MASTER_EXTENSION_ORIGIN to the exact Chrome extension origin after loading the unpacked extension.'
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js is required; no installer or package manager will be invoked.'
}

$existing = @(Get-NetTCPConnection -State Listen -LocalPort 11800 -ErrorAction SilentlyContinue)
if ($existing.Count -gt 0) {
    $owners = ($existing | Select-Object -ExpandProperty OwningProcess -Unique) -join ','
    throw "Port 11800 is already occupied by PID(s) $owners. Inspect the listener and stop it manually; this launcher will not terminate another service."
}

try {
    $fabric = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:11820/health' -TimeoutSec 3
} catch {
    throw 'The local Inference Fabric at 127.0.0.1:11820 is not reachable. Start and verify it separately; no fallback or download will be attempted.'
}
if ($fabric.service -ne 'heavenzfire-inference-fabric') {
    throw 'Port 11820 did not identify the expected HeavenzFire Inference Fabric.'
}

$env:HF_GPT_MASTER_HOST = '127.0.0.1'
$env:HF_GPT_MASTER_PORT = '11800'
$env:HF_GPT_MASTER_FABRIC_URL = 'http://127.0.0.1:11820'
$process = Start-Process -FilePath 'node' -ArgumentList @($gateway) -WorkingDirectory $repoRoot -PassThru -WindowStyle Hidden

try {
    $headers = @{
        Authorization = 'Bearer ' + $token
        Origin = $origin
    }
    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if ($process.HasExited) {
            throw "GPT Master gateway exited with code $($process.ExitCode)."
        }
        try {
            $health = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:11800/health' -Headers $headers -TimeoutSec 2
            if ($health.service -eq 'heavenzfire-ai-gateway' -and
                $health.security.auth_required -eq $true -and
                $health.security.authenticated -eq $true) {
                $ready = $true
                break
            }
        } catch {}
        Start-Sleep -Milliseconds 250
    }
    if (-not $ready) {
        throw 'Authenticated gateway health check did not pass.'
    }
    [pscustomobject]@{
        Service = $health.service
        Host = '127.0.0.1'
        Port = 11800
        Authenticated = $true
        FabricReady = $health.upstream.ok
        ProcessId = $process.Id
    }
} catch {
    if (-not $process.HasExited) {
        Stop-Process -Id $process.Id -ErrorAction SilentlyContinue
    }
    throw
}
