[CmdletBinding()]
param(
    [switch]$Once,
    [switch]$ForceRegression,
    [ValidateRange(30,86400)]
    [int]$IntervalSeconds = 300,
    [string]$Workspace = "C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire"
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

$StateRoot = Join-Path $Workspace ".heavenzfire-rd\adaptive"
$LogRoot = Join-Path $StateRoot "cycles"
$CandidatesPath = Join-Path $StateRoot "candidates.json"
$GraphPath = Join-Path $StateRoot "dependency-graph.json"
$StatePath = Join-Path $StateRoot "state.json"
$EventsPath = Join-Path $StateRoot "events.jsonl"
$LockPath = Join-Path $StateRoot "controller.lock"

function Write-AtomicJson {
    param(
        [string]$Path,
        [AllowNull()][object]$Value
    )

    $directory = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $directory)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }

    $json = ConvertTo-Json -InputObject $Value -Depth 30
    $temp = Join-Path $directory ([guid]::NewGuid().ToString("N") + ".tmp")
    $encoding = New-Object System.Text.UTF8Encoding($false)

    [IO.File]::WriteAllText($temp, $json, $encoding)

    try {
        if (Test-Path -LiteralPath $Path) {
            $backup = $Path + ".replace-backup"
            if (Test-Path -LiteralPath $backup) {
                Remove-Item -LiteralPath $backup -Force
            }

            try {
                [IO.File]::Replace($temp, $Path, $backup)
                if (Test-Path -LiteralPath $backup) {
                    Remove-Item -LiteralPath $backup -Force
                }
            }
            catch {
                if (Test-Path -LiteralPath $temp) {
                    Move-Item -LiteralPath $temp -Destination ($Path + ".new") -Force
                    Move-Item -LiteralPath ($Path + ".new") -Destination $Path -Force
                }
            }
        }
        else {
            Move-Item -LiteralPath $temp -Destination $Path -Force
        }
    }
    finally {
        if (Test-Path -LiteralPath $temp) {
            Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
        }
    }
}

function Write-Event {
    param([string]$Kind, [string]$Message, [object]$Data = $null)

    $event = [ordered]@{
        timestamp = (Get-Date).ToString("o")
        kind = $Kind
        message = $Message
        data = $Data
    }

    Add-Content -LiteralPath $EventsPath `
        -Value (ConvertTo-Json -InputObject $event -Depth 20 -Compress) `
        -Encoding UTF8
}

function Get-Field {
    param(
        [object]$Object,
        [string]$Name,
        [object]$Default
    )

    if ($null -eq $Object) {
        return $Default
    }

    $property = $Object.PSObject.Properties[$Name]

    if ($null -eq $property -or $null -eq $property.Value) {
        return $Default
    }

    return $property.Value
}

function Get-Fingerprint {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath (Join-Path $Path ".git"))) {
        return "NO_GIT_METADATA"
    }

    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        return "GIT_NOT_INSTALLED"
    }

    Push-Location $Path
    try {
        $head = (& git rev-parse HEAD 2>$null | Select-Object -First 1)
        $status = (& git status --porcelain 2>$null | Out-String).Trim()
        $payload = "$head`n$status"

        $sha = [Security.Cryptography.SHA256]::Create()
        try {
            $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
            return ([BitConverter]::ToString(
                $sha.ComputeHash($bytes)
            )).Replace("-", "").ToLowerInvariant()
        }
        finally {
            $sha.Dispose()
        }
    }
    finally {
        Pop-Location
    }
}

function Get-RamMB {
    try {
        $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
        return [int][math]::Round(
            ([double]$os.FreePhysicalMemory / 1024), 0
        )
    }
    catch {
        try {
            $os = Get-WmiObject Win32_OperatingSystem -ErrorAction Stop
            return [int][math]::Round(
                ([double]$os.FreePhysicalMemory / 1024), 0
            )
        }
        catch {
            return -1
        }
    }
}

function Test-Port {
    param([string]$Name, [int]$Port)

    $client = New-Object System.Net.Sockets.TcpClient

    try {
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne(1200, $false)

        if ($connected -and $client.Connected) {
            $client.EndConnect($async)
            return [pscustomobject]@{
                name = $Name
                port = $Port
                healthy = $true
            }
        }

        return [pscustomobject]@{
            name = $Name
            port = $Port
            healthy = $false
        }
    }
    catch {
        return [pscustomobject]@{
            name = $Name
            port = $Port
            healthy = $false
        }
    }
    finally {
        $client.Close()
    }
}

function Load-Candidates {
    param([string]$Path)

    $rawItems = @()

    if (Test-Path -LiteralPath $Path) {
        try {
            $raw = Get-Content -LiteralPath $Path -Raw

            if (-not [string]::IsNullOrWhiteSpace($raw)) {
                $parsed = ConvertFrom-Json -InputObject $raw

                if ($null -ne $parsed -and
                    $null -ne $parsed.PSObject.Properties["candidates"]) {
                    $rawItems = @($parsed.candidates)
                }
                else {
                    $rawItems = @($parsed)
                }
            }
        }
        catch {
            $invalidCopy = "$Path.invalid-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
            Copy-Item -LiteralPath $Path -Destination $invalidCopy -Force
            Write-Event "warning" "Invalid candidate JSON preserved." @{
                backup = $invalidCopy
                error = $_.Exception.Message
            }
            $rawItems = @()
        }
    }

    $normalized = @()
    $index = 0

    foreach ($item in $rawItems) {
        if ($null -eq $item) {
            continue
        }

        $index++

        $id = [string](Get-Field $item "id" ("candidate-{0:D3}" -f $index))
        $title = [string](Get-Field $item "title" "Unspecified improvement")
        $priorityValue = Get-Field $item "priority" 50

        try {
            $priority = [int]$priorityValue
        }
        catch {
            $priority = 50
        }

        $priority = [math]::Max(0, [math]::Min(100, $priority))
        $evidence = @(Get-Field $item "evidence" @())
        $status = [string](Get-Field $item "status" "open")

        $normalized += [pscustomobject]@{
            id = $id
            title = $title
            priority = $priority
            evidence = $evidence
            status = $status
        }
    }

    return ,$normalized
}

function Invoke-Regression {
    param([string]$Path)

    $testNames = @(
        "test-micro-federation.cjs",
        "test-federation-services.cjs",
        "test-provider-registry.cjs",
        "test-task-ledger.cjs",
        "test-ledger-orchestrator-worker.cjs",
        "test-capability-store.cjs",
        "semantic-acceptance.test.cjs"
    )

    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        return [pscustomobject]@{
            status = "blocked"
            reason = "Node.js not found"
            passed = 0
            failed = 0
            skipped = $testNames.Count
            results = @()
        }
    }

    $results = @()
    $passed = 0
    $failed = 0
    $skipped = 0

    foreach ($test in $testNames) {
        $searchRoots = @(
            $Path,
            (Join-Path (Split-Path -Parent $Path) "UnifiedCodebase\MicroFederation")
        ) | Select-Object -Unique

        $found = $null

        foreach ($searchRoot in $searchRoots) {
            if (-not (Test-Path -LiteralPath $searchRoot -PathType Container)) {
                continue
            }

            $found = Get-ChildItem -LiteralPath $searchRoot -Filter $test -File -Recurse `
                -ErrorAction SilentlyContinue |
                Where-Object {
                    $_.FullName -notmatch '\\(node_modules|\.git|\.heavenzfire-rd)\\'
                } |
                Select-Object -First 1

            if ($null -ne $found) {
                break
            }
        }

        if (-not $found) {
            $skipped++
            $results += [pscustomobject]@{
                test = $test
                status = "not_found"
            }
            continue
        }

        $log = Join-Path $LogRoot ($test + ".log")

        Push-Location $found.DirectoryName
        try {
            $output = & node $found.FullName 2>&1
            $exitCode = $LASTEXITCODE

            $output | Out-String |
                Set-Content -LiteralPath $log -Encoding UTF8

            if ($exitCode -eq 0) {
                $passed++
                $status = "passed"
            }
            else {
                $failed++
                $status = "failed"
            }

            $results += [pscustomobject]@{
                test = $test
                status = $status
                exit_code = $exitCode
                path = $found.FullName
            }
        }
        catch {
            $failed++
            $results += [pscustomobject]@{
                test = $test
                status = "error"
                error = $_.Exception.Message
            }
        }
        finally {
            Pop-Location
        }
    }

    $status = "passed"
    if ($failed -gt 0) {
        $status = "failed"
    }
    elseif ($passed -eq 0) {
        $status = "blocked"
    }

    return [pscustomobject]@{
        status = $status
        passed = $passed
        failed = $failed
        skipped = $skipped
        results = $results
    }
}

function Update-Graph {
    param(
        [object]$Health,
        [object]$Regression,
        [int]$RamMB
    )

    $candidates = @(Load-Candidates -Path $CandidatesPath)

    if ($candidates.Count -eq 0) {
        $candidates = @(
            [pscustomobject]@{
                id = "adapter"
                title = "Repair and verify the live orchestration adapter contract"
                priority = 95
                evidence = @()
                status = "open"
            },
            [pscustomobject]@{
                id = "queue-durability"
                title = "Make task queue and ledger recovery durable"
                priority = 90
                evidence = @()
                status = "open"
            },
            [pscustomobject]@{
                id = "provider-verification"
                title = "Verify independent live model-provider execution"
                priority = 80
                evidence = @()
                status = "open"
            },
            [pscustomobject]@{
                id = "resource-scheduler"
                title = "Add resource-aware scheduling and RAM admission controls"
                priority = 75
                evidence = @()
                status = "open"
            },
            [pscustomobject]@{
                id = "approval-audit"
                title = "Verify approval, audit, and rollback integration"
                priority = 70
                evidence = @()
                status = "open"
            }
        )
    }

    $ranked = @()

    foreach ($candidate in $candidates) {
        $score = [int]$candidate.priority

        if ($Regression.status -eq "failed") {
            $score = [math]::Min(100, $score + 15)
        }

        if ($RamMB -ge 0 -and $RamMB -lt 1024 -and
            $candidate.id -match "model|agent|provider") {
            $score = [math]::Max(0, $score - 20)
        }

        if ($candidate.id -match "adapter|queue|ledger|durab|approval|audit") {
            $score = [math]::Min(100, $score + 5)
        }

        $ranked += [pscustomobject]@{
            id = [string](Get-Field $candidate "id" "candidate-unknown")
            title = [string](Get-Field $candidate "title" "Unspecified improvement")
            priority = [int](Get-Field $candidate "priority" 50)
            computed_priority = $score
            evidence = @(Get-Field $candidate "evidence" @())
            status = [string](Get-Field $candidate "status" "open")
        }
    }

    $ordered = @(
        $ranked | Sort-Object -Property `
            @{ Expression = { [int]$_.computed_priority }; Descending = $true },
            @{ Expression = { [string]$_.id }; Descending = $false }
    )

    $graph = [ordered]@{
        generated_at = (Get-Date).ToString("o")
        mode = "read_only_adaptive_prioritization"
        regression_status = $Regression.status
        ram_available_mb = $RamMB
        endpoint_health = $Health
        candidates = $ordered
        constraints = @(
            "No source code edits",
            "No Git commits or remote mutations",
            "No task queue writes",
            "No model inference requests",
            "No generated action executed without review and approval"
        )
    }

    Write-AtomicJson -Path $CandidatesPath -Value $ranked
    Write-AtomicJson -Path $GraphPath -Value $graph

    return $graph
}

if (-not (Test-Path -LiteralPath $Workspace -PathType Container)) {
    throw "Workspace does not exist: $Workspace"
}

New-Item -ItemType Directory -Path $LogRoot -Force | Out-Null

try {
    $lock = New-Object IO.FileStream(
        $LockPath,
        [IO.FileMode]::OpenOrCreate,
        [IO.FileAccess]::ReadWrite,
        [IO.FileShare]::None
    )
}
catch {
    throw "Another controller is running or the lock is unavailable: $LockPath"
}

try {
    Write-Host "HEAVENZFIRE ADAPTIVE R&D" -ForegroundColor Cyan
    Write-Host "Workspace: $Workspace"
    Write-Host "State: $StateRoot"
    Write-Host "Mode: read-only monitoring, tests, and prioritization"
    Write-Host "Interval: $IntervalSeconds seconds"
    Write-Host "Stop with Ctrl+C"

    $previousFingerprint = ""

    if (Test-Path -LiteralPath $StatePath) {
        try {
            $saved = Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json
            $previousFingerprint = [string](Get-Field $saved "source_fingerprint" "")
        }
        catch {
            $previousFingerprint = ""
        }
    }

    $cycle = 0

    do {
        $cycle++
        $started = Get-Date
        Write-Host ""
        Write-Host "===== CYCLE $cycle =====" -ForegroundColor Yellow

        $fingerprint = Get-Fingerprint -Path $Workspace
        $changed = ($fingerprint -ne $previousFingerprint)
        $runTests = $ForceRegression -or $changed -or ($cycle -eq 1)

        if ($runTests) {
            Write-Host "Running regression suite..."
            $regression = Invoke-Regression -Path $Workspace
            $previousFingerprint = $fingerprint
        }
        else {
            $regression = [pscustomobject]@{
                status = "not_run_no_source_change"
                passed = 0
                failed = 0
                skipped = 0
                results = @()
            }
            Write-Host "No source changes; regression suite skipped."
        }

        Write-Host ("Regression: {0}; passed={1}; failed={2}; skipped={3}" -f
            $regression.status, $regression.passed,
            $regression.failed, $regression.skipped)

        $health = @(
            (Test-Port "ai_gateway" 11800),
            (Test-Port "llama_cpp" 11801),
            (Test-Port "mesh_bridge" 8081),
            (Test-Port "ollama" 11434),
            (Test-Port "ide_server" 11810)
        )

        foreach ($endpoint in $health) {
            $label = "DOWN"
            if ($endpoint.healthy) {
                $label = "UP"
            }
            Write-Host ("{0}: {1} (127.0.0.1:{2})" -f
                $endpoint.name, $label, $endpoint.port)
        }

        $ram = Get-RamMB
        Write-Host "Available RAM: $ram MB"

        $graph = Update-Graph -Health $health -Regression $regression -RamMB $ram

        $cycleFile = Join-Path $LogRoot ("cycle-{0:D6}.json" -f $cycle)

        $cycleRecord = [ordered]@{
            cycle = $cycle
            started_at = $started.ToString("o")
            completed_at = (Get-Date).ToString("o")
            source_fingerprint = $fingerprint
            source_changed = $changed
            regression = $regression
            endpoint_health = $health
            available_ram_mb = $ram
            candidates = $graph.candidates
        }

        Write-AtomicJson -Path $cycleFile -Value $cycleRecord

        Write-AtomicJson -Path $StatePath -Value ([ordered]@{
            last_cycle = $cycle
            last_completed_at = (Get-Date).ToString("o")
            source_fingerprint = $previousFingerprint
            regression_status = $regression.status
            available_ram_mb = $ram
            graph_path = $GraphPath
        })

        Write-Event "cycle_completed" "Cycle completed." @{
            cycle = $cycle
            regression = $regression.status
            ram_mb = $ram
            candidate_count = $graph.candidates.Count
        }

        Write-Host "Recorded: $cycleFile" -ForegroundColor Green

        if ($Once) {
            break
        }

        Start-Sleep -Seconds $IntervalSeconds
    }
    while ($true)
}
finally {
    if ($null -ne $lock) {
        $lock.Dispose()
    }

    Remove-Item -LiteralPath $LockPath -Force -ErrorAction SilentlyContinue
}