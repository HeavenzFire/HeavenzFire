# First-party MCP tool launch receipts

## Scope and baseline

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `docs/knowledge-fabric-adoption-20270102`
- Inspected baseline HEAD: `bd5b2d037a1f763de582588382fbfc44443fc5ae`
- No main-branch writes, pull request, merge, force-push, deployment, tunnel, online fleet, or external account action is part of this change.

At the inspected baseline, the following GitHub Actions runs were completed successfully:

| Workflow | Run ID | Result |
|---|---:|---|
| Knowledge Fabric Final Verification | 53314546214 | success |
| Knowledge Fabric Tests | 53314546209 | success |
| Browser Platform | 53314546358 | success |

The Gemini project settings previously registered Knowledge MCP and BrowserBridge MV3 by invoking their entrypoints directly. They did not pin a repository working directory or provide a common dependency/environment preflight. BrowserPlatform was a separate HTTP MCP service and was not included in the project Gemini settings. BrowserBridge unit tests validated handlers but did not exercise the JSON-RPC dispatcher.

## Implemented project entrypoints

The Gemini project settings route three first-party services through `tools/mcp-launcher.cjs`:

| MCP alias | Launch path | Advertised tools |
|---|---|---:|
| `heavenzfire-knowledge` | Python FastMCP over stdio | 9 |
| `heavenzfire-browser` | BrowserBridge MV3 Node server over stdio | 5 |
| `heavenzfire-browser-platform` | Owned Playwright service, local HTTP MCP, stdio adapter | 13 |

The launcher resolves paths from its own file, pins child working directories, rejects unsupported Node versions and missing dependencies, and treats unresolved Gemini environment placeholders as unset. It does not install packages, download Chromium, create credentials, launch a tunnel, start online mode, or modify existing services.

Knowledge runs with local services and cloud fallback disabled by default. The Gemini API key is not added to the project server configuration and is stripped from the child environment unless the owner explicitly opts in with `HEAVENZFIRE_CLOUD_FALLBACK=1`; an owner-provided key must already exist in the parent process environment.

BrowserPlatform is pinned to `127.0.0.1` and local mode. The stdio adapter starts its server only when the local health endpoint is absent, verifies the live health contract, proxies MCP messages to `/mcp`, and only terminates the child process that this adapter started.

BrowserBridge validates the exact extension ID and 32+ byte owner pairing secret before startup and restricts CDP to loopback HTTP. MCP handshake and tool discovery are tested separately from extension connectivity.

## External approval and credential blockers

### BrowserBridge requires owner-approved Chrome pairing

The Node MCP process can start and advertise its five tools, but operations on an existing Chrome tab require an owner-controlled pairing step:

1. In Chrome, open `chrome://extensions`, enable Developer mode, and load `UnifiedField/BrowserBridgeMV3` as an unpacked extension.
2. Review and approve the browser permissions requested by that extension.
3. Copy the exact generated 32-character extension ID.
4. In Extension Details, open Extension Options and save a random secret of at least 32 bytes.
5. Set `HF_EXTENSION_ID` and `HF_BRIDGE_TOKEN` in the local Gemini CLI process environment to those matching values.

The branch cannot perform the Chrome permission approval or access the owner's local pairing secret. The launcher therefore returns `BROWSER_PAIRING_REQUIRED` if these values are absent or unresolved. The automated smoke test uses a throwaway in-memory test value and verifies that an unpaired extension returns `EXTENSION_OFFLINE`; it does not claim a real Chrome session is connected.

### Runtime prerequisites are explicit

- Knowledge MCP: install `requirements-knowledge.txt` in the selected Python environment. The launcher preflights the FastMCP import but never installs Python packages.
- BrowserBridge: run `npm ci --prefix UnifiedField/BrowserBridgeMV3`. The launcher preflights the pinned `ws` dependency but never installs npm packages.
- BrowserPlatform: run `UnifiedField/BrowserPlatform/Install-HeavenzFire-Browser.ps1` locally to install Playwright and Chromium. The launcher refuses to download browser binaries or start a partial service.

### Separate workstation PeerLink MCP

`UnifiedField/PeerLink/Start-HeavenzFire-MCP.ps1` is a separate authenticated Streamable HTTP workstation service, not one of the three Gemini project-stdio aliases. It requires the owner's current-user DPAPI credential created locally by `Initialize-HeavenzFire-MCPKey.ps1`. That DPAPI material is not in GitHub and is not available to this repository-only session. No credential is created or read, privileged shell is not enabled, and no tunnel is started. PeerLink therefore remains an owner-local startup blocker, separate from the three project Gemini launchers.

## Verification boundaries

A JSON-RPC initialize plus tools/list test proves that the MCP process starts and advertises the expected names. It does not prove Chrome extension pairing, a local model response, Qdrant availability, or successful external navigation. BrowserPlatform's local integration test creates and closes an isolated session without visiting an external site. Knowledge MCP discovery does not invoke a model. No live inference or online fleet execution is claimed by these launch receipts.
