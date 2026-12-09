# HeavenzFire Native Desktop MCP

A standalone Windows file-access MCP server. It does not install a third-party desktop agent and does not expose a shell or process-execution tool.

## Requirements

- Windows 10/11
- Node.js 18 or newer
- PowerShell 5.1 or newer

## Start

From the repository root:

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\UnifiedField\PeerLink\Start-HeavenzFire-Desktop-MCP.ps1

The launcher creates a 384-bit random bearer token at:

    %LOCALAPPDATA%\HeavenzFire\state\desktop-mcp.token

The token file ACL is reset to the current Windows account only. Do not print, paste, commit, or share this token.

## Endpoints

- MCP: http://127.0.0.1:18991/mcp (Streamable HTTP, JSON-RPC)
- Health: http://127.0.0.1:18991/health (no credentials; loopback-only listener)

The listener binds only to IPv4 loopback. It is not an internet-facing service.

## Tools

- list_directory
- read_file
- get_file_info
- find_largest_files
- search_files
- write_file
- create_directory

Default authorized roots are Downloads, Documents, and Desktop. Override with HF_DESKTOP_ROOTS (semicolon-delimited on Windows). Paths must be absolute. Symlinks and junctions are rejected. Recursive searches are limited to 10,000 entries, depth 16, and 15 seconds. Reads and writes are limited to 1 MiB. Writes use a same-directory temporary file and rename. Directory creation is one level at a time.

No shell, process execution, deletion, elevation, arbitrary network access, or access outside the configured roots is provided.

## Browser ChatGPT connectivity

A local loopback MCP server is not reachable from ChatGPT's cloud browser session. Running this launcher, opening a tunnel, or changing a local client configuration does not attach tools to an already-open ChatGPT browser conversation.

To make a remote MCP service available to a supported ChatGPT integration, the owner must deploy a public HTTPS MCP endpoint and configure an authentication method supported by that integration. Use an authenticated reverse proxy or relay that terminates TLS and forwards only to this loopback listener. Do not port-forward port 18991 directly, disable authentication, or embed the local bearer token in a public plugin package. Confirm the target ChatGPT product surface supports remote MCP before deploying ingress.

## Validation

Run the dependency-free integration tests:

    node --test test/desktop-mcp-server.test.cjs

GitHub Actions runs the same tests on Windows and Ubuntu for pushes and pull requests.
