# Ephemeral self-hosted runner: launch the 10k job

This provisions one temporary GitHub Actions runner, executes at most one queued job, and removes the runner registration when that job ends. No personal access token, repository token, secret, or token environment variable is requested or written to this repository.

## One-command launch

Run the matching command on the machine that will host the runner, from any working directory:

**Linux / macOS (Bash):**
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/HeavenzFire/HeavenzFire/hardbake/local-orchestrator-dots/scripts/runner-launch.sh)
```

**Windows (PowerShell 7 or Windows PowerShell 5.1):**
```powershell
irm https://raw.githubusercontent.com/HeavenzFire/HeavenzFire/hardbake/local-orchestrator-dots/scripts/runner-launch.ps1 | iex
```

For an auditable local copy, download the script first and run `bash ./runner-launch.sh` or `./runner-launch.ps1`.

## Prerequisites

- GitHub CLI (`gh`) installed and already authenticated as an account with repository administration permission to manage Actions runners for `HeavenzFire/HeavenzFire`.
- Network access to GitHub and the runner host.
- Linux/macOS: `curl`, `tar`, `jq`. Windows: `curl.exe`, `Expand-Archive`, PowerShell, and GitHub CLI.
- Node.js 22 on the runner host for the job.
- For real Ollama inference, set the repository Actions variables `OLLAMA_HOST` and `OLLAMA_MODEL` to a reachable Ollama endpoint and installed model. These are non-secret configuration values. If they are absent, the logical 10k workload still runs and the receipt records model inference as unavailable; it does not fabricate model successes.

## Queue and dispatch

1. Start the one-command script. It creates a short-lived runner registration token through the already-authenticated `gh` credential store, configures the runner with the `heavenzfire-ephemeral` label and `--ephemeral`, then waits for one job.
2. In GitHub, open **Actions → Launch 10k Logical Dots → Run workflow**.
3. Select `ephemeral` for **Runner target**. The job matches `self-hosted, heavenzfire-ephemeral`. Leave the default `hosted` selection to use `ubuntu-latest`.
4. The runner exits after the one job; the launcher removes its temporary directory. If no job is queued, it waits. Stop it with Ctrl+C; the ephemeral registration is discarded on the next job or can be removed from **Settings → Actions → Runners**.

## Security boundaries

- The scripts do not ask for, store, echo, or export a PAT or repository token. They use the existing `gh` login and request a short-lived runner-registration token just in time. GitHub's runner configuration command receives that token as a process argument; run on a trusted machine and do not enable shell tracing or process-command auditing that records arguments.
- The scripts use a temporary directory, do not install a persistent service, and do not register a persistent runner.
- Do not run an untrusted workflow on a machine containing sensitive files or credentials. The runner executes repository workflow code with the host user's permissions.
- The workflow uses the automatic GitHub Actions token only for the checkout action, with read-only contents permission and credential persistence disabled. No repository token is supplied by the operator.

## Evidence

The job uploads `receipt.json`, `receipt.sig`, `receipt-public-key.pem`, `receipt-verification.json`, `dots-chain.jsonl`, and `dots-instance-registry.jsonl` as the `launch-10k-<run-id>-<attempt>` artifact. The receipt reports actual logical Dots processed, model sample attempts/successes/failures, duration, throughput, and verification outcomes. A successful logical run does not imply successful model inference: inspect the separate `inference` fields.
