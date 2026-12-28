# Microsoft / Copilot Exclusion Register

**Scope:** HeavenzFire/HeavenzFire, branch feat/heavenzfire-forge-platform-20261227.

**Policy:** Microsoft Copilot, GitHub Copilot, Microsoft Edge, and Microsoft APIs/services are not authorized integration targets. No new Microsoft connector, API, browser, agent, or account integration may be added. This register distinguishes removed active routes from existing platform dependencies that require an explicit owner migration decision.

## Removed or disabled in this branch

| Surface | Change | Verification target |
|---|---|---|
| .devcontainer/devcontainer.json | Removed GitHub.copilot, the optional GitHub Pull Requests extension, and the Microsoft-owned ms-python.python / ms-python.vscode-pylance extensions. The editor extension list is empty. | JSON parse; config grep has no Copilot extension. |
| UnifiedField/SophiaUnified/core.mjs | Removed Microsoft Copilot and GitHub Copilot seat records. Removed them from route and staffing tables. | Sophia tests assert no Copilot/Microsoft seat, route, or staffing IDs. |
| UnifiedField/PeerLink/heavenzfire-mcp.cjs | Feature-branch source removes Microsoft Edge executable discovery from toolchain_inventory / lighthouse_status. | Branch source is Chrome-only, but persistent live MCP PID 25936 still runs from the original dirty worktree and its live toolchain_inventory still reports Edge. Live exclusion is NOT verified until a safe watchdog handoff/rebaseline. |
| UnifiedField/BrowserBridge/browser-task-runner.cjs | Feature-branch runner is Google Chrome-only; no Edge fallback. | Isolated branch BrowserBridge suite passes; persistent MCP runtime has not loaded this code. |

## Retained historical references — not active integrations

- UnifiedField/BrowserBridgeMV3/evidence/ladder-run-2026-12-28.json mentions GitHub Copilot only in a negative execution-boundary statement explaining that synthetic worker IDs are not Copilot sessions.
- UnifiedField/unified-field-repository-registry.json retains the historical HeavenzFire/MicrosoftEdge-Extensions repository entry and related evidence. That entry describes a sample/community repository and explicitly does not treat it as an installed or finished extension. It is excluded from runtime use.
- Historical diagnostic and documentation files mention Windows or Microsoft products as factual environment context. Those references are not executable routes.

## Existing Microsoft-owned dependencies — owner decision required

| Dependency | Why it remains | Migration options | Cost / risk to validate before approval |
|---|---|---|---|
| Windows 11 workstation, PowerShell, DPAPI | Current owner-controlled development host and local credential/integrity platform. | Dedicated Linux workstation; dual-boot Linux; Linux VM on separately controlled hardware. WSL alone does not remove the Windows host dependency. | Revalidate filesystem semantics, service supervision, key custody, signing, browser automation, and all PowerShell scripts. Hardware and migration effort are unknown; no purchase authorized. |
| GitHub.com remote, GitHub Actions, GitHub CLI | Current repository host, PR #435, issue/workflow history, and branch CI. GitHub is Microsoft-owned. | Self-hosted Forgejo/Gitea with mirrored repositories; self-hosted CI runners; optional read-only GitHub mirror during transition. | Migrate branches, tags, PR/issue history, artifacts, release records, secrets, permissions, webhooks, runners, and audit evidence. Operational hosting, backups, TLS/DNS, and maintenance costs require measurement. No migration authorized. |
| mcr.microsoft.com/devcontainers/python:1-3.12-bookworm | Existing Dev Container base-image source. Replacing it would introduce a different external image dependency and rebuild the environment. | Owner-approved digest-pinned Python base image from a non-Microsoft registry, or a self-hosted OCI mirror. | Verify provenance, digest pinning, reproducibility, package availability, and CI parity. No replacement or new dependency authorized. |

## Explicit exclusions and controls

- No Microsoft Graph, Azure, Microsoft identity, Microsoft Copilot, GitHub Copilot, or Edge API calls are authorized.
- Edge may remain installed on the host as an operating-system fact, but HeavenzFire runtime discovery and browser automation must not select or invoke it.
- GitHub and Windows are disclosed as current Microsoft-owned dependencies, not silently represented as Microsoft-free.
- No migration, spend, outreach, publication, credential change, or account change is performed by this register.
- Any future replacement requires a separate owner decision, a branch-only migration plan, parity tests, rollback evidence, and measured cost/operational impact.
## Live verification boundary — 2026-12-28

- Persistent MCP process: PID 25936, launched from the original dirty worktree at e2e-light/UnifiedField/PeerLink/heavenzfire-mcp.cjs; live MCP server reports 25 tools. The local connector surface exposes 22 functions. The feature-branch source currently defines 27 tools; it is not live-loaded.
- Live toolchain_inventory still lists a Microsoft Edge executable candidate. The branch code removes Edge discovery, but that does not change the currently running process.
- MCP watchdog process PID 7420 and the redundant watchdog scheduled task are active. The established Start-HeavenzFire-MCP.ps1 script refuses restart while a watchdog owns supervision. No watchdog, MCP, or seat task was stopped or restarted.
- Therefore the branch exclusion is implemented and tested, but the live-runtime exclusion remains pending a safe owner-authorized watchdog handoff.

## Windows and PowerShell runtime dependencies - retained pending port

| Component | Measured dependency | Porting requirement |
|---|---|---|
| UnifiedField/PeerLink/Start-HeavenzFire-MCP.ps1 | Windows PowerShell, Task Scheduler, Get-CimInstance, Get-NetTCPConnection, and Stop-Process are used by the established MCP activation/restart path. | Keep operational on Windows. Port activation, exact-process ownership checks, health verification, and rollback to a Linux service manager only after parity tests. |
| UnifiedField/PeerLink/HeavenzFire-MCP-Watchdog.ps1 | Scheduled-task supervision, Windows process inspection, and a single-owner mutex. Live watchdog PID 7420 is active; HeavenzFire-MCP-Watchdog-Redundant is Running. | Do not stop or replace during this cycle. Design a handoff and equivalent single-owner recovery before any migration. |
| UnifiedField/BrowserBridge/browser-task-runner.cjs | Chrome profile lock diagnostics invoke powershell.exe and Get-CimInstance to identify matching chrome.exe owners. This is a Windows-only diagnostic path; it does not invoke Edge. | Retain on the Windows host. Add a separately tested Linux process-inspection implementation before moving BrowserBridge to Linux. |
| .devcontainer/devcontainer.json | Editor extension list is empty; Copilot, GitHub Pull Requests, and Microsoft Python/Pylance extensions are not provisioned by this configuration. | Preserve the empty extension list. Do not add Microsoft/Copilot extensions during migration. |

The active watchdog process and task ownership are a live safety boundary. The feature-branch launcher now recognizes the installed task names and actual watchdog script process, so a restart is refused while supervision is active. No runtime process was stopped.
