# HeavenzFire PeerLink duplicate and scheduled-task audit

**Date:** 2026-12-28
**Repository:** `HeavenzFire/HeavenzFire`
**Branch:** `feat/heavenzfire-forge-platform-20261227`
**Audit baseline HEAD:** `ca7e76ed2eda96a0e6e2ec08992425c2348354a3`

## Repository content-hash audit

Scope: repository working tree; excluded `.git` and `node_modules`. SHA-256 only. No file contents were changed by this audit.

| Measure | Result |
|---|---:|
| Files enumerated | 1,670 |
| Files successfully hashed | 1,666 |
| Hash errors / unreadable files | 4 |
| Unique content hashes | 1,662 |
| Duplicate content groups | 1 |
| Extra copies in duplicate groups | 4 |
| Files under PeerLink + tools/watchdog | 48 |
| Duplicate content groups in PeerLink + tools/watchdog | 0 |
| Extra duplicate copies in PeerLink + tools/watchdog | 0 |
| MCP/PeerLink/watchdog/integrity-named files | 52 |

The one repository-wide duplicate group consists of five zero-byte files (four extra empty copies). It is not in PeerLink or the watchdog directory. No files were deleted or renamed.

The four hash errors are the live log files `UnifiedField/InferenceFabric/inference-fabric/compat-gateway.log`, `compat-gateway.log.err`, `fabric.log`, and `fabric.log.err`; they are not counted as unique or duplicate. Their read failures remain unresolved. The changed/untracked InferenceFabric working-tree files were not modified by this audit. This audit is not a claim that every repository artifact or external runtime replica was inspected.

## Windows scheduled-task audit

Read-only Task Scheduler inspection:

| Measure | Result |
|---|---:|
| Total registered scheduled tasks | 223 |
| Relevant MCP/PeerLink/watchdog tasks | 7 |
| Relevant tasks enabled | 7 |
| Relevant tasks running at inspection | 4 |
| Exact duplicate action groups | 1 |
| Tasks in the duplicate action group | 2 |

### Exact duplicate action

`HeavenzFire-MCP-Watchdog` and `HeavenzFire-MCP-Watchdog-Redundant` have the same executable, script path, and `-EnableShell` argument. One is Running with a logon trigger; the other is Ready with a time trigger. Both use `IgnoreNew` and configured restart count 999. Their mutex may serialize the legacy script, but the duplicate task registrations are not independent failover proof.

### Other relevant task findings

- `HeavenzFire-MCP-Permanent`: Enabled, Ready, logon trigger, Highest run level, 999 restarts, 1-minute restart interval, 72-hour execution limit. Action includes `Start-HeavenzFire-GPT.ps1 -EnableShell -ExposeTunnel`. Last task result observed: `1`.
- `HeavenzFire-Watchdog`: Enabled, Running, logon trigger, Limited run level, no execution time limit, 999 restarts, 1-minute restart interval. Action points to repository `tools/watchdog/HeavenzFire-Watchdog.ps1`.
- `HeavenzFireMCP`: Enabled, Ready, separate HFMCP path, logon trigger, 3 restarts.
- `HeavenzFirePeerLinkSupervisor`: Enabled, Running, logon trigger, Limited run level. Last task result observed: `2147946720`.
- `HeavenzFireNetWatchdog`: Enabled, Running, logon trigger, Limited run level.

Numeric task result codes are recorded as observed; they are not interpreted here.

## Secret-scan result

The bounded PeerLink scan covered 43 files and 419,680 bytes. It reported one `credential_assignment` pattern in `heavenzfire-mcp.test.cjs`, line 575: a deliberately synthetic password assignment used to test the secret scanner. No secret value was returned by the scanner. Two protected files were skipped by policy. This finding is a test fixture, not evidence of an exposed live credential.

A separate bounded repository scan covered 500 files and 2,596,867 bytes with no findings; it was capped and is not a full-repository secret-clearance claim.

## Runtime integrity

The local runtime integrity verifier returned:
- verified: `true`
- sequence: `3883`
- head hash: `c4e316c69c0266bd25d1b3daeba54323fe195bfd4ac94af925c8a222f632023f`

## Actions and limitations

- No scheduled task was registered, changed, started, stopped, disabled, or deleted.
- No repository duplicate was deleted or renamed.
- No logoff or reboot was performed.
- The task duplication and the shell/tunnel-enabled legacy startup action require owner review before claiming reboot/logoff recovery proof.
