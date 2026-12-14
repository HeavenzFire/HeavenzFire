# Desktop Operator Runbook — Windows / Unified Field

Applies to owner-authorized Windows desktop, local Python tools, Ollama, PeerLink, local orchestrator, and dashboard.
Does not assume fixed ports, installed services, a specific model, or a live remote bridge. Verify local configuration before relying on any endpoint.

## 1. Preflight
Open a normal, non-elevated PowerShell session unless a specific step requires elevation.

~~~powershell
$ErrorActionPreference = "Stop"
Get-Date -Format o
$PSVersionTable.PSVersion
Get-ComputerInfo | Select-Object WindowsProductName, WindowsVersion, OsArchitecture
Get-PSDrive -PSProvider FileSystem
Get-Command git, python, ollama -ErrorAction SilentlyContinue | Select-Object Name, Source, Version
~~~

Check repository identity and working-tree safety:

~~~powershell
git rev-parse --show-toplevel
git status --short --branch
git log -1 --oneline
~~~

Do not overwrite uncommitted work or run commands copied from untrusted logs without inspection.

## 2. Inspect listeners and processes
Ports below are examples only, not proof of configuration.

~~~powershell
$ports = 11434, 18797, 18990, 18991
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $ports -contains $_.LocalPort } |
  Sort-Object LocalPort |
  Select-Object LocalAddress, LocalPort, OwningProcess
Get-Process -ErrorAction SilentlyContinue |
  Where-Object { $_.ProcessName -match 'ollama|python|node' } |
  Select-Object Id, ProcessName, Path
~~~

For each listener, confirm executable ownership and bind address. Local-only services should bind to loopback, not 0.0.0.0 or an unreviewed interface.

## 3. Check Ollama, if installed/configured

~~~powershell
Get-Command ollama -ErrorAction Stop
ollama --version
ollama list
~~~

If configured on the default loopback port:

~~~powershell
Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 3
~~~

Do not expose the API to a LAN or public interface as a shortcut. Distinguish executable missing, process stopped, port mismatch, bind mismatch, and model-not-installed. A manifest entry is not proof of loaded model.

## 4. Check repository diagnostics

~~~powershell
python --version
python -m unittest tests.test_health_probe tests.test_validate_capabilities tests.test_unified_field -v
python tools/health_probe.py examples/nodes.json --timeout 2
python tools/unified_field.py examples/capability-registry.json examples/nodes.json --timeout 2
~~~

Example endpoints may intentionally be offline. DARK is an honest diagnostic result when they do not respond. Do not change examples to point at unknown hosts.

For configured PeerLink/orchestrator/dashboard services, inspect their own documented health endpoints and logs. Record status, timeout, and timestamp. Redact tokens and sensitive query parameters. Dashboard reachability does not prove phone, hub, or remote-model reachability.

## 5. Start / stop / restart
1. Read the component README and launcher before execution.
2. Confirm process path, configuration, bind address, data directory, and log directory.
3. Confirm backup/checkpoint and free disk space.
4. Start only the named component using its repository launcher.
5. Verify process identity, listener bind, health endpoint, and a harmless read-only operation.
6. Stop using the documented graceful stop. Do not terminate all node, python, or ollama processes.
7. After restart, verify journal recovery and ensure no duplicate side effects.

Never start a second instance until port ownership and journal locking behavior are understood.

## 6. Resource pressure

~~~powershell
Get-Volume | Select-Object DriveLetter, FileSystemLabel, SizeRemaining, Size
Get-CimInstance Win32_OperatingSystem | Select-Object TotalVisibleMemorySize, FreePhysicalMemory
Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 12 ProcessName, Id, WorkingSet64
~~~

Do not delete model weights, user data, logs under investigation, journals, backups, or unknown cache directories to free space. Identify ownership and retention policy first. Pause nonessential jobs before cleanup.

## 7. Recovery and rollback
- Preserve logs and journal files before repair.
- Compare current configuration with last known-good version/hash.
- Restore only from a verified backup; test to a separate location first where possible.
- Revert the smallest known change; do not reset the environment as a first response.
- Re-run narrow tests, then relevant integration checks.
- Record what was not tested, especially physical device, phone-to-desktop, remote network, and real model inference.

## Desktop acceptance
- [ ] Operator identity and repository branch confirmed.
- [ ] Working tree preserved; no unreviewed destructive action.
- [ ] Required binaries and versions recorded.
- [ ] Listeners mapped to expected process and bind address.
- [ ] Local health checks and relevant tests executed with results captured.
- [ ] No unexpected outbound traffic observed, or egress inspection marked NOT VERIFIED.
- [ ] Backup/rollback path identified.
- [ ] No secrets or personal data included in evidence.
