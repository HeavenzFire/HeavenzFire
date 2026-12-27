# HeavenzFire Browser Fabric

A local-first browser-control integration for HeavenzFire and compatible AI agents. It packages the existing Chrome DevTools MCP server as a reusable MCP connection, so ChatGPT-compatible hosts, Gemini CLI, Muse-like agents, and local agents can use the same browser-control protocol without requiring ChatGPT Work mode.

## What it does

- Connects to a user-authorized, already-running Chrome session using Chrome's `--autoConnect` flow (Chrome 144+).
- Exposes Chrome DevTools automation and inspection tools over standard MCP stdio.
- Can be launched independently by any MCP-compatible agent; it is not dependent on a ChatGPT conversation.
- Explicitly disables Chrome DevTools MCP usage statistics and update checks.
- Keeps browser control local; it introduces no hosted proxy, telemetry collector, advertising, or HeavenzFire data-ingestion service.

## Install and connect

1. Use a supported MCP host that can launch a local stdio server.
2. Install this private plugin/package in that host.
3. In Chrome 144+, open `chrome://inspect/#remote-debugging` and enable the user-authorized remote-debugging connection.
4. Start the MCP connection. Chrome should present its own permission dialog. Approve only if you intend to grant that agent access to the selected browser profile.
5. Confirm the agent can list pages and read a harmless public page before allowing page modifications.

The `mcp.json` launches `chrome-devtools-mcp@1.11.0` with `--autoConnect` and `--no-usage-statistics`; it also sets `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1`.

## Multiple agents

Each MCP-compatible client can launch its own server process and request user-authorized access to Chrome. For coordinated multi-agent work, use one designated browser operator at a time or partition work by separate Chrome profiles. Do not assume independent MCP sessions safely share one mutable tab state.

## Privacy boundary

This package disables the underlying server's usage statistics and update checks. It does not store browser content itself. Browser content returned to an AI agent is still processed under that agent/provider's own data-handling terms. Local browser execution does not mean model inference is local.

## Scope and limitations

- Requires a local MCP host and compatible Chrome.
- Automatic connection requires Chrome 144+ and explicit browser approval.
- It does not bypass authentication, CAPTCHAs, MFA, site restrictions, or browser permission prompts.
- It does not silently install Chrome or enable remote debugging.
- If auto-connect is unavailable, use a dedicated Chrome profile and loopback-only debugging port; never expose that port to a LAN or the public internet.