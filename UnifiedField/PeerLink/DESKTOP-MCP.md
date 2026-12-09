# HeavenzFire Native Desktop MCP

Independent Windows MCP server; no third-party desktop agent or device registry.

## Start

Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\UnifiedField\PeerLink\Start-HeavenzFire-Desktop-MCP.ps1` from the repository root. Requires Node.js 18+.

Endpoint: `http://127.0.0.1:18991/mcp` (Streamable HTTP JSON-RPC). Bearer token is generated locally at `%LOCALAPPDATA%\HeavenzFire\state\desktop-mcp.token`. Default roots: Downloads, Documents, Desktop. File reads/writes are capped at 1 MiB. No shell, process execution, delete, or elevation tools are exposed.

**Remote connection:** ChatGPT in the cloud cannot reach a loopback URL. A user-controlled HTTPS reverse proxy or relay with TLS and authenticated ingress must forward `/mcp` to `127.0.0.1:18991`. Never expose the local HTTP listener directly to the internet or publish the bearer token. This implementation is the local server foundation, not yet a completed remote connection.
