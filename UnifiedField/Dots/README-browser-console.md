# Dots-backed browser console authorization

This is an extension of the existing Dots Core, not a second approval or lease system.

## Authority and data flow

1. The owner creates a `browser_console` task with an exact tab ID, exact HTTP(S) origin, `console.read` capability, bounded expiry, event cap, and `maxRetries: 0`.
2. The owner signs the task using the existing Ed25519 Dots owner key via `dots-owner.cjs approve`. Dots verifies the signature against the task digest and appends the approval to its hash-chained journal.
3. The MV3 background service worker claims only `browser_console` tasks through the existing Dots lease API. It validates the signed approval marker, capability schema, tab ID, origin, expiry, and retry policy before attaching Chrome's debugger API.
4. The worker heartbeats the fenced Dots lease. It detaches on expiry, revocation, lease loss, debugger detach, or API failure. A stale lease cannot complete a task.
5. Dots stores only the terminal summary and event count. Sanitized console events remain in `chrome.storage.session` for the current browser session and are returned to GPT only through the local MCP bridge. They are not copied to the Dots journal.

The extension permission `debugger` is a privileged Chrome permission. Chrome displays its permission warning at install/update. Runtime console capture remains disabled unless the owner enables it in extension options **and** a currently valid Dots owner-signed task is available.

## Console scope

- Only future `Runtime.consoleAPICalled` and `Runtime.exceptionThrown` events are captured; historical console output is not read.
- Only string and primitive arguments are retained. Object previews, request headers, cookies, web storage, password fields, and page globals are not read.
- Text is bounded and redacted for common bearer/token/password/secret patterns.
- No console content is sent to a remote endpoint. Dots API calls are fixed to `http://127.0.0.1:18799`; MCP traffic remains on the existing loopback WebSocket.
- All HTTP(S) domains remain owner-approved per the existing extension policy. There is no domain allowlist. Non-HTTP(S) schemes remain unsupported.
- No cookie extraction, network interception, arbitrary code execution, or page script injection is added.

## Local setup

Run the focused Dots API on loopback:

```powershell
$env:HF_DOTS_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'
$env:HF_DOTS_JOURNAL = Join-Path $env:LOCALAPPDATA 'HeavenzFire\\Dots\\dots-browser-console-events.jsonl'
node UnifiedField/Dots/dots-console-server.cjs
```

Create a bounded authorization for an existing tab and origin:

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'HeavenzFire\\Dots\\owner-keys'
$env:HF_DOTS_OWNER_PRIVATE_KEY_FILE = Join-Path $keys 'dots-owner-ed25519-private.pem'
node UnifiedField/Dots/dots-console-task.cjs 123 https://example.com 30000 20
node UnifiedField/Dots/dots-owner.cjs approve <task-id> "Authorize console.read for this tab and origin"
```

In Chrome extension options, enter the same Dots API token and explicitly enable console access. The token is kept in `chrome.storage.session`, not persistent local storage. It is sent only to the fixed loopback Dots API and is never included in logs or page messages.

MCP tools `console_status`, `console_results`, `console_revoke`, and `console_clear` expose only the extension's current session state. Revocation detaches the debugger and completes the Dots task with a terminal `revoked` result. Clearing removes session console text.

## Failure semantics

Missing token, unavailable Dots API, invalid/expired approval, wrong tab/origin, debugger attach failure, heartbeat failure, or stale lease never yields console data. Invalid owner grants are terminally failed in Dots; transient attach failures are cooperatively released with a delay; uncertain network/lease state detaches immediately and reports ABSTAIN. No automatic retry is allowed for console tasks.
