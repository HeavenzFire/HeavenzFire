# Connect HeavenzFire to an MCP-compatible client

The Windows workstation bridge exposes a stateless MCP Streamable HTTP endpoint. A compatible client must support HTTPS MCP and bearer authentication.

## Start safely

From the repository root:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-MCP.ps1
```

Enroll the high-entropy bearer once with `.\\UnifiedField\\PeerLink\\Initialize-HeavenzFire-MCPKey.ps1`. It stores the key encrypted with Windows DPAPI under `%LOCALAPPDATA%\\HeavenzFire\\state\\mcp-token.dpapi`; a separate SHA-256 verifier file contains no plaintext key. Run `.\\UnifiedField\\PeerLink\\Copy-HeavenzFire-MCPKey.ps1` locally to copy the key to the clipboard, then paste it only into the MCP client's secret field. Never paste it into chat or commit it. Routine restarts reuse the same key; startup does not auto-create, expire, or rotate it.

For an always-on local bridge, use the logon watchdog task described in [WINDOWS-BRIDGE.md](WINDOWS-BRIDGE.md). `GET /health` on port 18888 reports listener, server version/protocol, credential fingerprint status, watchdog status, and uptime without disclosing the filesystem root. The bridge does not require fresh OAuth. It currently has no built-in OAuth cache loader; if an external adapter configures `HF_MCP_OAUTH_STATE_FILE`, expired access tokens are pruned while valid entries are retained, and corrupt state has a distinct diagnostic.

The default filesystem scope is the repository root. PowerShell execution is disabled by default. For broader access, explicitly opt in:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-MCP.ps1 -ExposeTunnel -FullProfile -EnableShell
```

`-FullProfile` expands read scope to the current user's profile. Writes remain repository-root-only and require a non-main branch. `-EnableShell` enables arbitrary PowerShell as the logged-in user; this is privileged execution. Neither switch is enabled by default. Without `-EnableShell`, the `run_command` tool returns a disabled error.

## Exposed tools

- `heavenzfire_status`: read-only health for PeerLink and the orchestrator.
- `list_files`, `list_directory`, `get_file_info`, `search_files`, `find_largest_files`, and `read_file`: bounded read-only access within the configured root.
- `write_file` and `create_directory`: repository-root-only mutations on a checked-out non-main branch; `.git`, `.env`, key, token, secret, credential, and DPAPI paths are denied.
- `run_command`: disabled unless `-EnableShell` is explicitly supplied.

The MCP server binds to loopback. The default launcher creates no public tunnel. `-ExposeTunnel` is an explicit opt-in for an outbound Cloudflare quick tunnel; the URL is temporary and a third-party relay is involved. Keep it off for local-only use. The local service continues to bind only to `127.0.0.1`.

If your ChatGPT workspace supports custom MCP connectors, configure the HTTPS URL ending in `/mcp` and the bearer key in its secret field. Otherwise use an MCP-compatible client that supports Streamable HTTP.


If port 18888 is already serving an older MCP process, the launcher validates the health contract and will not terminate an unknown listener. A legacy DPAPI token without the verifier sidecar can continue to work with the standalone launcher, but watchdog enrollment requires an explicit owner-key replacement; update the client's bearer secret after that one-time change. Never stop a process unless its executable and command line identify this repository's `heavenzfire-mcp.cjs`.


The desktop workspace tools are part of this existing MCP service; no second desktop server or plaintext token file is used. See `DESKTOP-MCP.md` for tool bounds and write policy.


---

## Browser tools

Install the local browser runtime once:

```powershell
cd .\UnifiedField\BrowserPlatform
.\Install-HeavenzFire-Browser.ps1
```

The first browser-tool call starts the Browser Platform on `127.0.0.1:18889`. Each `browser_create_session` call requires an explicit exact-origin allowlist. The available browser tools cover session creation/list/close, navigation, click, fill, keypress, scroll, history, reload, page snapshot, and screenshot. Click/press can submit website actions; allowlist only the exact site origins you intend to use.

## MCP client registration

Configure the compatible client with the HTTPS URL ending in `/mcp` and the bearer key in its secret field when remote connections are enabled for that client. ChatGPT connector registration and account/workspace support are client-side actions; this launcher does not register a connector or make account changes.

## Limits

- The MCP server is separate from the PeerLink inference worker.
- Local browser service and MCP listeners remain loopback-only.
- The browser session uses ephemeral isolated contexts; it does not import personal browser cookies or store passwords.
- Public tunneling is opt-in and not started by the default launcher.
