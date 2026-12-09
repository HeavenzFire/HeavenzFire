# Connect HeavenzFire to ChatGPT

This adds a stateless MCP Streamable HTTP endpoint for the Windows workstation.

## What it exposes

- `heavenzfire_status`: PeerLink and orchestrator health.
- `list_files` and `read_file`: inspect the logged-in user's home directory.
- `write_file`: write files within that directory.
- `run_command`: run PowerShell as the logged-in Windows user.

Treat `write_file` and `run_command` as privileged operations. The MCP bearer key is equivalent to access to these tools. Do not publish it, commit it, or paste it into a conversation.

## Windows setup

1. Install Node.js 18+ and Cloudflare Tunnel (`winget install --id Cloudflare.cloudflared -e`).
2. In PowerShell, run:

   ```powershell
   .\UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1
   ```

3. Keep the launcher-created processes running. It prints the HTTPS `trycloudflare.com` MCP URL and a random API key. The key is also stored encrypted with Windows DPAPI under `%LOCALAPPDATA%\HeavenzFire\state\mcp-token.dpapi`.
4. Run `.\Copy-HeavenzFire-MCPKey.ps1` in a local PowerShell window to copy the DPAPI-protected bearer key to your clipboard. Paste it into the connector's API-key/Bearer secret field. The key is not printed into the terminal or chat transcript.
5. Verify that the connector exposes the five `heavenzfire_*` / workstation tools, then call `heavenzfire_status`.

The tunnel is outbound from Windows; no inbound router port-forwarding is needed. The local MCP server binds only to loopback. The bearer key is mandatory.

## Important limitations

- A Cloudflare quick tunnel URL is temporary and changes when the tunnel is recreated. Reconfigure the connector with the new URL after restarting the quick tunnel.
- The MCP server is a separate process from the PeerLink inference bridge.
- ChatGPT connector registration is an account/UI action and cannot be performed by this local launcher or by a GitHub commit.
- This initial implementation uses a bearer API key and stateless JSON-RPC over Streamable HTTP. Keep the key private and stop the tunnel when not in use.
