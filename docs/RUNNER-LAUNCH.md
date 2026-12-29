# Ephemeral self-hosted runner: launch the 10k job

This provisions one temporary GitHub Actions runner, executes at most one queued job, and removes the runner registration when that job ends. No personal access token, repository token, secret, or token environment variable is requested or written to this repository.

## One-command launch

Run the matching command on the machine that will host the runner, from any working directory:

**Windows (PowerShell 7 or Windows PowerShell 5.1):**
```powershell
irm https://raw.githubusercontent.com/HeavenzFire/HeavenzFire/hardbake/local-orchestrator-dots/scripts/runner-launch.ps1 | iex
```

**Linux / macOS (Bash):**
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/HeavenzFire/HeavenzFire/hardbake/local-orchestrator-dots/scripts/runner-launch.sh)
```

## Zach's immediate launch

The merge push already queued workflow run **52526476812** against the `heavenzfire-ephemeral` label. Start the command above on the runner host; do not dispatch a second run. The script waits for the queued job, runs it once, and exits when the job is complete.

For a future manual run, open **Actions → Launch 10k Logical Dots → Run workflow**, choose `ephemeral` for **Runner target**, then start the launcher. Choosing `hosted` uses `ubuntu-latest`.

## Prerequisites

- GitHub CLI (`gh`) installed and already authenticated as an account with repository administration permission to manage Actions runners for `HeavenzFire/HeavenzFire`.
- Network access to GitHub and the runner host.
- Linux/macOS: `curl`, `tar`, `jq`; Linux also needs `sudo` for the runner dependency installer when dependencies are missing. Windows: PowerShell, `curl.exe`, `Expand-Archive`, and GitHub CLI.
- Node.js 22 on the runner host for the job.
- For real Ollama inference, set the repository Actions variables `OLLAMA_HOST` and `OLLAMA_MODEL` to a reachable Ollama endpoint and installed model. These are non-secret configuration values. If absent, the logical 10k workload still runs and the receipt records model inference as unavailable; it does not fabricate model successes.

## Security boundaries

- The scripts do not ask for, store, echo, or export a PAT or repository token. They use the existing `gh` login and request a short-lived runner-registration token just in time. GitHub's runner configuration command receives that token as a process argument; run on a trusted machine and do not enable shell tracing or process-command auditing that records arguments.
- The scripts use a temporary directory, do not install a persistent service, and register with `--ephemeral`; GitHub removes the runner registration after its one job.
- Do not run an untrusted workflow on a machine containing sensitive files or credentials. The runner executes repository workflow code with the host user's permissions.
- The workflow grants read-only contents permission and disables checkout credential persistence. No repository token is supplied by the operator.

## Evidence

The job uploads `receipt.json`, `receipt.sig`, `receipt-public-key.pem`, `receipt-verification.json`, `dots-chain.jsonl`, and `dots-instance-registry.jsonl` as the `launch-10k-<run-id>-<attempt>` artifact. The receipt reports actual logical Dots processed, model sample attempts/successes/failures, duration, throughput, and verification outcomes. A successful logical run does not imply successful model inference: inspect the separate `inference` fields.
