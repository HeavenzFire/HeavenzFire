# Windows Host Recovery Diagnostics

This collector records a bounded, read-only snapshot for investigating Windows boot instability, unexpected shutdowns, TPM state, and BitLocker protection status.

## Run

From PowerShell 5.1 or later in this directory:

    .\Get-UnifiedFieldHostDiagnostics.ps1

Optional collection window and output path:

    .\Get-UnifiedFieldHostDiagnostics.ps1 -SinceHours 168 -MaxEventsPerLog 500 -OutputDirectory "$env:LOCALAPPDATA\HeavenzFire\Diagnostics"

The script writes a versioned JSON report and adjacent SHA-256 sidecar under the local user's %LOCALAPPDATA%\HeavenzFire\Diagnostics directory by default. It collects event metadata (not event message text), OS build/last-boot time, selected TPM readiness fields, Secure Boot state, BitLocker volume status, and crash-dump file metadata.

## Security and interpretation boundaries

- Read-only: it does not unlock volumes, alter BitLocker, clear or provision the TPM, change firmware settings, or restart the machine.
- It never requests or records recovery passwords, key protectors, encryption keys, volume contents, or dump contents.
- Event IDs 41, 1001, and 6008 are useful indicators of an unexpected shutdown/bugcheck path, but they do not independently establish root cause.
- A TPM-backed boot succeeding after a full power disconnect is not evidence that BitLocker encryption was bypassed. Compare the event timeline and protection status before drawing that conclusion.
- A dump-file inventory confirms only that a file exists; it does not analyze the dump.
- Reports can still contain device metadata. Review and redact them before attaching to a public GitHub issue. Do not upload raw crash dumps or recovery material.
- The script has not been executed on a target Windows machine merely because it is present in GitHub. Record actual PowerShell version, command, timestamp, output, and exit status before marking collection verified.

## Tests

From UnifiedField/QuantumLab:

    node --test .\Get-UnifiedFieldHostDiagnostics.test.cjs

This is a static source-contract test. It does not substitute for executing the collector on Windows.
