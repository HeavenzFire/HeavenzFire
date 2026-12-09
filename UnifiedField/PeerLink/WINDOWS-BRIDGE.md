# Windows Bridge Launcher

This is the one-command Windows entrypoint for the existing PeerLink and Unified Field orchestrator.

## Start

From the repository root in PowerShell:

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\UnifiedField\PeerLink\Start-HeavenzFire-Bridge.ps1

The launcher starts one Node.js process containing the PeerLink hub on 127.0.0.1:18990, a Windows worker registered with inference.chat capability, and Unified Field's 16-role orchestrator on 127.0.0.1:18797 configured to dispatch through PeerLink.

Node.js 18+ and a local OpenAI-compatible inference runtime are required. The default runtime is Ollama at http://127.0.0.1:11434. If no model is explicitly configured, the launcher selects the first installed Ollama model. Set HF_PEERLINK_INFERENCE_URL and HF_PEERLINK_MODEL before launch to select another loopback inference runtime and installed model.

## Verify

    Invoke-RestMethod http://127.0.0.1:18990/health
    Invoke-RestMethod http://127.0.0.1:18797/health

The orchestrator health response should report provider: peerlink.

## Stop

The default launcher runs the bridge as a hidden child process. Identify the node process running peerlink-windows.cjs in Task Manager, then stop only that process. For foreground operation, add -Foreground and use Ctrl+C to stop it cleanly.

## Security and scope

- Both HTTP listeners bind only to loopback.
- The bootstrap bearer secret is generated with the OS cryptographic RNG and passed through the child process environment. It is not printed or written to the repository.
- The worker accepts only inference.chat tasks and calls a local inference endpoint.
- No remote shell, arbitrary filesystem access, browser control, or elevated operation is exposed.
- Task approval remains in the Unified Field orchestrator (propose -> approve -> run).
- Event journal, task ledger, and logs are stored under the current user's LOCALAPPDATA HeavenzFire directory, outside the repository.

## Limits

This launcher brings up the bridge on the Windows machine where it is executed. It does not remotely start a process on that machine from GitHub or from this chat. Remote workers on other machines must separately run the PeerLink agent with an HTTPS hub URL and a securely provisioned token; do not expose the loopback hub directly to the public internet.
