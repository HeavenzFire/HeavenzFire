# Windows workstation setup

The Unified Field LocalOrchestrator sends bounded specialist prompts to a configured local model. The roles are not separate model processes. The scheduler caps concurrent role calls and keeps workers separate from shell, filesystem, browser, and GitHub write tools.

## Prerequisites

- Node.js 18 or later.
- Ollama only when using a local Ollama model.

No GitHub CLI login is required to run the local coordinator. This launcher does not call `gh`, inspect GitHub credentials, or send repository data to a hosted provider.

## Prepare the local inference runtime

Start Ollama separately and inspect the models already installed:

```powershell
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Set `HF_LOCAL_MODEL` to the exact installed model name when it differs from `heavenzfire-runtime:latest`. The launcher does not download models or contact a hosted inference provider.

## Start the coordinator

From the repository root:

```powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1
```

For a coordinator-only startup without checking the local Ollama endpoint:

```powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1 -SkipOllamaCheck
```

This does not make model inference available if a local runtime is not running. The listener remains on `127.0.0.1`.

## Verify

In a second PowerShell window:

```powershell
Invoke-RestMethod http://127.0.0.1:18797/health
Invoke-RestMethod http://127.0.0.1:18797/api/agents
```

Do not expose port 18797 directly to a LAN or the public internet. PeerLink is a separate authenticated transport with its own explicit setup.

## Task lifecycle

The existing task lifecycle separates proposal, approval, and execution. A completed run means the configured model returned role analyses; it does not prove that recommendations are correct or that code was changed. Verification, branch writes, merge, and deployment remain separate actions.

## Connection boundaries

The local orchestrator receives no GitHub credentials and does not autonomously push commits. The ChatGPT GitHub connector is a separate authenticated connection. Keep repository edits branch-scoped and review them independently before merge.

## Troubleshooting

- If Ollama is unreachable, start it and retry the loopback health request.
- If the model is missing, set `HF_LOCAL_MODEL` to a name shown by `ollama list`; the launcher will not pull it.
- If port 18797 is occupied, use `-Port 18798`.
- A healthy HTTP process does not prove model availability.
