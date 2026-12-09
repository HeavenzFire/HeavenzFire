# Connect HeavenzFire to an MCP-compatible client

The Windows workstation bridge exposes a stateless MCP Streamable HTTP endpoint. A compatible client must support HTTPS MCP and bearer authentication.

## Start safely

From the repository root:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-MCP.ps1 -ExposeTunnel
```

The launcher stores a high-entropy bearer key encrypted with Windows DPAPI under `%LOCALAPPDATA%\\HeavenzFire\\state\\mcp-token.dpapi`. Run `.\\UnifiedField\\PeerLink\\Copy-HeavenzFire-MCPKey.ps1` locally to copy the key to the clipboard, then paste it only into the MCP client's secret field. Never paste it into chat or commit it.

The default filesystem scope is the repository root. PowerShell execution is disabled by default. For broader access, explicitly opt in:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-MCP.ps1 -ExposeTunnel -FullProfile -EnableShell
```

`-FullProfile` expands file access to the current user's profile. `-EnableShell` enables arbitrary PowerShell as the logged-in user; this is privileged remote command execution. Use it only with a trusted client and keep the bearer key private. Without that switch, the `run_command` tool returns a disabled error.

## Exposed tools

- `heavenzfire_status`: read-only health for PeerLink and the orchestrator.
- `list_files` and `read_file`: read-only access within the configured root.
- `write_file`: writes within the configured root.
- `run_command`: disabled unless `-EnableShell` is explicitly supplied.

The MCP server binds to loopback. `-ExposeTunnel` creates an outbound Cloudflare quick tunnel; the URL is temporary and changes after restart. The local service continues to bind only to `127.0.0.1`.

If your ChatGPT workspace supports custom MCP connectors, configure the HTTPS URL ending in `/mcp` and the bearer key in its secret field. Otherwise use an MCP-compatible client that supports Streamable HTTP.


If port 18888 is already serving an older MCP process without the DPAPI token file, stop that exact HeavenzFire process before running the updated launcher. The launcher refuses to create a new key while an older process is still running, preventing a copied key from silently mismatching the live server.
