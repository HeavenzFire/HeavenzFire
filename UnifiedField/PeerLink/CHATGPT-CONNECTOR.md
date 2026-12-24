# Connect HeavenzFire to an MCP-compatible client

The Windows workstation bridge is a stateless MCP Streamable HTTP endpoint. It binds to loopback and uses a bearer token protected with Windows DPAPI.

## Start locally first

From the repository root in PowerShell:

```powershell
.\UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1
```

The default starts only the local endpoint at `http://127.0.0.1:18888/mcp`; no Cloudflare tunnel or public endpoint is created. The token is stored under `%LOCALAPPDATA%\HeavenzFire\state\mcp-token.dpapi`. To put it in a compatible client's secret field, run `.\UnifiedField\PeerLink\Copy-HeavenzFire-MCPKey.ps1` locally; never paste the token into chat, logs, or source control.

An HTTPS remote endpoint is optional. Only when a remote MCP client needs it, run the launcher with `-ExposeTunnel`. This starts an outbound Cloudflare quick tunnel; its URL is temporary and a third-party relay is involved. Do not enable this for local-only use.

## Default capability boundaries

- `heavenzfire_status`: read-only loopback health for PeerLink and the LocalOrchestrator.
- `list_files` and `read_file`: file access inside the repository root by default.
- `write_file`: allowed only when the configured root is exactly the Git repository root and the current branch is neither `main` nor `master`. `.git`, `.env`, key, token, secret, credential, and DPAPI paths are denied.
- `run_command`: PowerShell execution is disabled unless the local launcher is explicitly started with `-EnableShell`. This is privileged execution as the logged-in user.
- `-FullProfile` expands the read scope to the user profile. It does not make writes to that broader root eligible for the repository branch-write guard.

Use `-EnableShell` or `-FullProfile` only when separately required. Neither is enabled by default.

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
