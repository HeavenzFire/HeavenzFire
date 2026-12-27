# Connect HeavenzFire to an MCP-compatible client

The Windows workstation bridge exposes a stateless MCP Streamable HTTP endpoint. A compatible client must support HTTPS MCP and bearer authentication.

## Start safely

From the repository root:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-MCP.ps1
```

The launcher stores a high-entropy bearer key encrypted with Windows DPAPI under `%LOCALAPPDATA%\\HeavenzFire\\state\\mcp-token.dpapi`. Run `.\\UnifiedField\\PeerLink\\Copy-HeavenzFire-MCPKey.ps1` locally to copy the key to the clipboard, then paste it only into the MCP client's secret field. Never paste it into chat or commit it.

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


If port 18888 is already serving an older MCP process without the DPAPI token file, stop that exact HeavenzFire process before running the updated launcher. The launcher refuses to create a new key while an older process is still running, preventing a copied key from silently mismatching the live server.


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
