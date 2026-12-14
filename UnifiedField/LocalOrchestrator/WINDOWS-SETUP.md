# Windows workstation setup

This repository already contains a bounded sixteen-role orchestrator. The roles are prompts sent to a configured model; they are not sixteen independent AI model processes. The scheduler caps concurrent role calls at four. Workers have no shell, filesystem, browser, or GitHub write tools.

## Prerequisites

- Node.js 18 or later
- GitHub CLI (`gh`)
- Ollama for local inference

Install GitHub CLI from https://cli.github.com/ and Ollama from https://ollama.com/.

## Connect this Windows workstation to GitHub

Open PowerShell in your local clone and run:

```powershell
gh auth login
gh auth status
gh repo view HeavenzFire/HeavenzFire
```

Use GitHub CLI's browser-based login. Do not paste a token into chat or commit it to the repository. The ChatGPT GitHub connector and local `gh` authentication are separate connections. This setup connects the workstation's own Git client to GitHub.

## Start a local model

Start Ollama and ensure the configured model is installed:

```powershell
ollama pull heavenzfire-runtime:latest
ollama list
```

If you use another model, set its exact installed name in `HF_LOCAL_MODEL`.

## Start the coordinator

From the repository root:

```powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1
```

The launcher checks Node, GitHub CLI authentication, and the local Ollama endpoint before starting. It does not send GitHub credentials to the model runtime.

For a coordinator-only startup without prerequisite checks:

```powershell
.\UnifiedField\LocalOrchestrator\Start-HeavenzFire.ps1 -SkipGitHubCheck -SkipOllamaCheck
```

This does not make model inference available if Ollama is not running.

## Verify

In a second PowerShell window:

```powershell
Invoke-RestMethod http://127.0.0.1:18797/health
Invoke-RestMethod http://127.0.0.1:18797/api/agents
```

The service binds to loopback only. Do not expose port 18797 to a LAN or the public internet.

## Submit a task

The existing task lifecycle separates proposal, approval, and execution:

```powershell
$proposal = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18797/api/tasks' -ContentType 'application/json' -Body (@{ goal = 'Review the repository architecture and propose the three highest-value improvements.' } | ConvertTo-Json)
$id = $proposal.task.id
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$id/approve" -ContentType 'application/json' -Body '{"approve":true}'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18797/api/tasks/$id/run" -ContentType 'application/json' -Body '{}'
Invoke-RestMethod http://127.0.0.1:18797/api/tasks
```

A completed run means the configured model returned role analyses. It is not proof that recommendations are correct or that code was changed. Verification, merge, and deployment remain separate actions.

## Connection boundaries

The local `gh` login connects your workstation to GitHub. The ChatGPT GitHub connector is separate and can already inspect and commit repository files. The local coordinator does not receive GitHub credentials or autonomously push commits. This separation is intentional. A future GitHub worker should use a dedicated, branch-scoped credential and a narrow repository allowlist, with no merge or release capability.

## Troubleshooting

- If `gh auth status` fails, run `gh auth login` interactively.
- If Ollama is unreachable, start it and check `Invoke-RestMethod http://127.0.0.1:11434/api/tags`.
- If the model is missing, set `HF_LOCAL_MODEL` to a name shown by `ollama list`.
- If port 18797 is occupied, use `-Port 18798`.
- A healthy HTTP process does not prove model availability.
