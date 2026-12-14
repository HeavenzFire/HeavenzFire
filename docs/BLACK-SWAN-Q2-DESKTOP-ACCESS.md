# Q2 — BLACK SWAN Desktop Access Blockers & Load Sequence

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** worker/q2-desktop-access-blockers  
**Status:** Desktop-dependent runbook. Desktop execution is not claimed by this commit.  
**Authority:** GPT prepares branch artifacts; Muse reviews/merges and verifies; Zach approves.  
**Boundary:** Lawful self-hosting only. No bypassing, hacking, impersonation, credential extraction, quota manipulation, or unauthorized access to Muse, Meta, or third-party services. Never put credentials, private keys, recovery codes, or tokens in Git, chat, logs, screenshots, or evidence.

## 1. Completion definition

BLACK SWAN is operational for supported workloads when it can run local inference without depending on a third-party inference quota. This does not remove ISP bandwidth limits, model-license obligations, hardware limits, or optional external API limits. Cloud fallback must be disabled by default; unsupported workloads must fail closed rather than silently sending private data to a cloud provider.

Acceptance checklist:
- [ ] Hardware/OS inventory captured and reviewed.
- [ ] Local admin/install permissions confirmed by Zach.
- [ ] Storage, model license, and bandwidth plan approved.
- [ ] Backup and tested rollback point created.
- [ ] Ollama (or another approved local inference runtime) installed and healthy.
- [ ] Approved model downloaded; digest and license recorded.
- [ ] UnifiedField listens only on 127.0.0.1:8765.
- [ ] Browser extension loaded from an authorized local build; permissions reviewed.
- [ ] PeerLink/orchestrator connectivity verified without LAN/WAN exposure.
- [ ] Offline/local-only routing, restart recovery, and rollback tests pass.
- [ ] Evidence packet redacted, hashed, and stored on this worker branch.
- [ ] Muse verification and Zach approval recorded before merge.

## 2. Zach desktop access checklist

Zach runs these checks locally and shares only non-secret outputs or redacted screenshots.

### A. OS and platform
- [ ] Windows edition, version, build, architecture; or Linux distribution/version.
- [ ] WSL2/virtualization status if required by the selected runtime.
- [ ] Secure Boot and virtualization support where applicable.
- [ ] GPU driver version/date and pending reboot/update state.
- [ ] Confirm OS is supported and patched; do not disable security controls to force installation.

PowerShell:
```powershell
Get-ComputerInfo | Select-Object WindowsProductName, WindowsVersion, OsBuildNumber, OsArchitecture, CsName
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture, LastBootUpTime
```

### B. CPU, GPU, VRAM, RAM
- [ ] CPU model, physical cores, logical processors, virtualization capability.
- [ ] GPU model(s), driver, dedicated VRAM, shared GPU memory.
- [ ] Installed and currently available RAM.
- [ ] Confirm backend compatibility (CPU/CUDA/ROCm/Vulkan or supported alternative) using current official runtime requirements.
- [ ] Select model size/quantization only after measuring available memory; do not assume system RAM equals usable VRAM.

PowerShell:
```powershell
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed
Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer, Model, @{N='RAM_GB';E={[math]::Round($_.TotalPhysicalMemory/1GB,2)}}
Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion, AdapterRAM, VideoModeDescription
Get-Counter '\Memory\Available MBytes'
```
Use GPU-vendor tools for authoritative VRAM reporting where available.

### C. Disk and filesystem
- [ ] System/workspace drive free and total space.
- [ ] Model-cache location and expected download footprint.
- [ ] Capacity for model + temporary download/unpack space + operational headroom.
- [ ] Reliable local filesystem and verified backup destination.

PowerShell:
```powershell
Get-Volume | Select-Object DriveLetter, FileSystem, FileSystemLabel,
  @{N='SizeGB';E={[math]::Round($_.Size/1GB,2)}},
  @{N='FreeGB';E={[math]::Round($_.SizeRemaining/1GB,2)}}
Get-PSDrive -PSProvider FileSystem
```

### D. Administrative and installation rights
- [ ] Zach confirms whether the account is a local administrator.
- [ ] Zach explicitly authorizes each installer/elevation prompt.
- [ ] Confirm trusted package source (official vendor installer or approved package repository).
- [ ] Confirm endpoint protection permits the signed runtime.
- [ ] Keep Defender, firewall, SmartScreen, and security controls enabled.
- [ ] Record installer version and published checksum/signature.

PowerShell:
```powershell
whoami
whoami /groups
Get-ExecutionPolicy -List
Get-MpComputerStatus | Select-Object AntivirusEnabled, RealTimeProtectionEnabled
```
Do not change execution policy system-wide. Prefer signed scripts and narrowly scoped approved execution.

### E. Ollama and model download readiness
- [ ] Confirm Ollama source/version and service health.
- [ ] Confirm model/cache directory and available storage.
- [ ] Check download bandwidth, metered-connection status, and data cap.
- [ ] Zach approves model, quantization, license, and expected size before download.
- [ ] Download from the official registry/source; record digest where available.
- [ ] Smoke-test a small model before downloading a larger model.
- [ ] Review model license; no model is presumed free of obligations.

PowerShell:
```powershell
ollama --version
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```
A purely local inference path needs no third-party API key. Optional external connectors are separate, opt-in integrations.

### F. Ports and binding
Target endpoints (verify against actual configuration; these are targets, not claims of current availability):
- UnifiedField: TCP 127.0.0.1:8765
- PeerLink: TCP 127.0.0.1:18990 (if enabled)
- Orchestrator: TCP 127.0.0.1:18797 (if enabled)
- Ollama: TCP 127.0.0.1:11434

- [ ] Identify conflicting listeners.
- [ ] Bind to 127.0.0.1, not 0.0.0.0 or public/LAN interfaces, unless a separately reviewed network design requires otherwise.
- [ ] Keep Windows Firewall enabled; no router port-forwarding, UPnP exposure, or public tunnel.
- [ ] Verify loopback health after each service starts.

PowerShell:
```powershell
$ports = 8765,18990,18797,11434
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $ports -contains $_.LocalPort } |
  Select-Object LocalAddress, LocalPort, OwningProcess
foreach ($port in $ports) {
  Test-NetConnection 127.0.0.1 -Port $port -InformationLevel Detailed
}
```
A failed TCP check is not a defect if that optional service is not installed/enabled yet. Record expected versus observed state.

### G. Browser and extension load
- [ ] Record browser name/version/channel and test profile.
- [ ] Use a reviewed local extension build from the authorized repository branch.
- [ ] Load unpacked extension only from the verified build directory; record build hash.
- [ ] Review manifest permissions, host permissions, content scripts, native messaging, and service-worker behavior.
- [ ] Grant minimum permissions; broad all-sites access requires documented justification.
- [ ] Confirm extension communicates only with the approved loopback endpoint and rejects unexpected origins.
- [ ] Test in a clean browser profile before daily-use profile.
- [ ] Never export cookies, browser databases, passwords, or session tokens.

### H. Keys and secrets — Zach only
- [ ] Zach generates required encryption/signing keys locally using the approved procedure.
- [ ] Private keys stay in Zach-controlled OS key store, hardware-backed store, or encrypted local vault.
- [ ] Zach enters credentials directly into local UI/OS prompts; GPT and Muse never receive them.
- [ ] Share public keys/fingerprints only when needed and explicitly approved.
- [ ] Store secret references/variable names in configuration, never secret values.
- [ ] Rotate any accidentally exposed secret and remove it from logs/history as appropriate.
- [ ] No API key is required for local inference.

### I. Backup and rollback
- [ ] Stop services cleanly before backing up mutable databases/configuration.
- [ ] Back up configuration, manifests, local state, and required databases; exclude credentials unless encrypted backup is explicitly configured.
- [ ] Record timestamp, destination class, size, and SHA-256 manifest.
- [ ] Verify backup readability and test restore to an isolated location.
- [ ] Record current runtime/model versions and previous known-good package.
- [ ] Rollback: stop services → preserve diagnostic logs → restore prior snapshot → reactivate prior runtime → restart loopback services → run smoke tests.
- [ ] Never overwrite the only backup; Zach approves restore point before destructive updates.

PowerShell hash manifest:
```powershell
Get-ChildItem -File -Recurse .\backup-staging |
  Get-FileHash -Algorithm SHA256 |
  Export-Csv .\backup-sha256.csv -NoTypeInformation
```

## 3. Ordered load sequence

Do not skip gates or parallelize destructive steps.

1. **Freeze and inventory.** Pause other queues. Capture OS, CPU/GPU/VRAM/RAM, disk, network, ports, browser, runtime versions, and installed services. No install yet.
2. **Review compatibility.** Compare hardware/OS with current official runtime requirements. Select backend and a small licensed model that fits measured memory.
3. **Create recovery point.** Back up configuration/data, generate SHA-256 manifest, and verify a test restore before changing the machine.
4. **Prepare workspace.** Fetch HeavenzFire/HeavenzFire and checkout worker/q2-desktop-access-blockers. Verify clean tree and branch. Do not write to main.
5. **Install local inference runtime.** Zach authorizes official installer; record version/hash; reboot only if required.
6. **Verify inference service.** Confirm Ollama listens on loopback and API responds. Download one approved small model; record identifier, digest, and license; run a smoke prompt.
7. **Configure BLACK SWAN.** Use reviewed branch build. Set explicit local-only mode; disable cloud fallback by default. Deny outbound network for local inference except separately approved update/download actions.
8. **Load UnifiedField.** Start on 127.0.0.1:8765. Use the actual service contract for health/handshake; do not invent a health path.
9. **Load PeerLink/orchestrator.** Start only required components in dependency order. Confirm peer identity and queue state without granting undeclared shell/filesystem access.
10. **Load browser extension.** Clean test profile, reviewed build, minimal permissions, exact loopback origin.
11. **Run acceptance suite.** Capture commands, timestamps, exit codes, stdout/stderr, versions, and redacted listener observations.
12. **Restart/recovery test.** Restart services or desktop; confirm intentional startup policy, service recovery, and no duplicate queue execution.
13. **Rollback drill.** Restore the test backup in isolation or perform approved rollback rehearsal; prove prior known-good configuration starts.
14. **Seal evidence.** Redact secrets/personal data, hash evidence, commit packet to this worker branch.
15. **Approval gates.** GPT reports measured facts/limitations; Muse independently reviews and verifies; Zach approves. No merge to main until all approvals are explicit.

## 4. Verification tests

| ID | Test | Pass condition |
|---|---|---|
| Q2-01 | Platform inventory | OS/build, CPU, GPU/VRAM, RAM, disk captured; unknowns marked unknown |
| Q2-02 | Permissions | Install rights confirmed by Zach; security controls remain enabled |
| Q2-03 | Runtime provenance | Source/version/hash recorded; version command succeeds |
| Q2-04 | Model readiness | Approved model present; license/digest recorded; fits measured resources |
| Q2-05 | Local inference | Prompt returns non-empty response with cloud fallback disabled |
| Q2-06 | Loopback binding | Required services bind only to 127.0.0.1 |
| Q2-07 | UnifiedField | TCP 8765 and application health/handshake pass |
| Q2-08 | PeerLink/orchestrator | Enabled services healthy; peer/queue state matches baseline |
| Q2-09 | Extension | Clean-profile load; minimum permissions; approved loopback only |
| Q2-10 | Egress policy | Cached local model works with external network unavailable; no cloud fallback |
| Q2-11 | Secret hygiene | No tokens, cookies, keys, passwords, or recovery codes in repo/logs/evidence |
| Q2-12 | Restart | Services recover; no duplicate queued work or corrupted state |
| Q2-13 | Backup integrity | Manifest verifies; isolated restore is readable |
| Q2-14 | Rollback | Prior known-good version/config starts and passes smoke tests |
| Q2-15 | Regression | Repository tests pass; failures/skips explicitly reported |
| Q2-16 | Branch isolation | All artifacts/commits on worker branch; main ref unchanged |
| Q2-17 | Approval | Muse verification and Zach approval recorded before merge |

Local checks (run on Zach's desktop):
```powershell
ollama --version
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags

Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in 8765,18990,18797,11434 } |
  Format-Table LocalAddress,LocalPort,OwningProcess -AutoSize

8765,18990,18797,11434 | ForEach-Object {
  Test-NetConnection 127.0.0.1 -Port $_ -WarningAction SilentlyContinue |
    Select-Object ComputerName,RemotePort,TcpTestSucceeded
}

git -C <REPOSITORY_PATH> status --short --branch
git -C <REPOSITORY_PATH> rev-parse --abbrev-ref HEAD
git -C <REPOSITORY_PATH> rev-parse HEAD
```
Replace <REPOSITORY_PATH> with the actual local clone path. Run project-specific tests from repository instructions. A test is not PASS without captured command, exit code, and output.

## 5. Evidence packet

Create evidence/q2-desktop-access/<YYYYMMDD-HHMMZ>/ with:

- README.md — scope, operator, machine alias (not personal username), timestamp/timezone, branch and commit.
- platform-inventory.txt — redacted OS/hardware/runtime inventory.
- storage-network-ports.txt — free disk, bandwidth method/result, listener addresses and port results.
- runtime-provenance.txt — installer source/version/published checksum; model identifier/license/digest.
- load-sequence.log — ordered commands, timestamps, exit codes; redact unnecessary paths/usernames.
- acceptance-results.md — Q2-01 through Q2-17 PASS/FAIL/BLOCKED and evidence references.
- backup-restore.md — backup location class, manifest verification, restore/rollback result.
- extension-review.md — browser version, extension build hash, permissions, allowed origins.
- sha256-manifest.txt — hashes of evidence files.
- approval-record.md — Muse verification and Zach approval status; no signatures/private keys.

Evidence rules:
- Use machine alias such as ZDH, not personal account identifiers.
- Redact usernames, home paths, serial numbers, device IDs, tokens, and unrelated personal data.
- Never include browser profile exports, cookies, private keys, passwords, API tokens, recovery codes, or unredacted environment dumps.
- Screenshots are supplemental; command output and test exit codes are primary.
- Mark each test PASS, FAIL, or BLOCKED. A planned test is not a pass.
- Hash the packet after redaction.

## 6. Current blockers

| Blocker | Zach action | Exit condition |
|---|---|---|
| Hardware unknown | Run OS/CPU/GPU/RAM/disk inventory | Resource envelope documented |
| Install authority unknown | Confirm admin rights; approve official installer | Install path authorized |
| Model fit unknown | Approve model/license after memory/storage review | Model selected and downloaded |
| Bandwidth unknown | Confirm metering/cap; run trusted bandwidth check | Download feasibility established |
| Port ownership unknown | Run listener inventory | Conflicts resolved without broad exposure |
| UnifiedField state unknown | Start local service; provide redacted health result | 127.0.0.1:8765 handshake passes |
| Browser permissions unknown | Load reviewed build in clean profile | Approved loopback-only connection |
| Key provisioning pending | Generate keys locally; retain private keys | Only public fingerprint/proof shared if needed |
| Backup/rollback unproven | Create and test recovery point | Restore/rollback drill passes |
| End-to-end validation pending | Run acceptance suite | Evidence packet contains measured outcomes |

## 7. Stop conditions

Mark BLOCKED and stop if installer provenance/signature is unverified; model license is unclear; a service binds publicly/unexpectedly; extension requests unexplained permissions or contacts an unapproved host; local mode silently falls back to cloud; backup cannot be verified; rollback is unsafe; or a test would require bypassing a third-party quota, account restriction, access control, or security boundary. If secrets enter logs/screenshots/repository, stop, rotate as appropriate, and remediate exposure.

## 8. Handoff / approval record

- Repository: HeavenzFire/HeavenzFire
- Worker branch: worker/q2-desktop-access-blockers
- Main branch: unchanged by this work.
- Desktop execution: pending Zach desktop access.
- Desktop acceptance suite: not run in this commit.
- Muse review/verification: pending.
- Zach approval: pending.
- Merge authorization: not granted.

**Next operator action:** Zach runs Sections 2A–2C first and supplies the redacted inventory. That determines safe model/runtime selection before installation or a large download.
