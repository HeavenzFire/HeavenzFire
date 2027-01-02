# ZDH self-hosted GitHub Actions runner

This repository is currently public. The ZDH workflows therefore use a narrow trust boundary:

- Only pushes to `fix/hive-orchestrator-ready` select the ZDH runner.
- Pull-request validation stays on GitHub-hosted runners.
- Fork pull requests are excluded from the local-orchestrator and UF-TCP jobs.
- The 16-role inference workflow has no pull-request or manual-dispatch trigger; it runs only for pushes to the exact branch.
- Every job targeting ZDH requires the labels `self-hosted`, `Windows`, `X64`, `zdh-8gb`, and `heavenzfire-inference`.
- One registered runner with those labels gives a one-job-at-a-time execution lane. Do not register a second ZDH runner with the same labels.
- The workflow does not cancel older runs. Do not add `cancel-in-progress: true` to this lane.

## Security boundary while the repository is public

A public repository is not an ideal home for a persistent self-hosted runner. Fork pull requests must never execute on ZDH, and these workflows deliberately avoid that path. However, anyone with write access to this repository can push workflow or code changes that execute on the runner. Runner labels are routing, not authorization.

Use a dedicated, standard (non-administrator) Windows account for the runner, keep it scoped to this repository, do not expose personal files or browser profiles to its workspace, and do not store personal credentials or long-lived secrets on the runner. Do not run untrusted PR code on it. If all repository write collaborators cannot be trusted with code execution on ZDH, the safe alternative is to make the repository private before registering the runner. Do not assume the public-repository configuration provides private-repository isolation.

## Register on ZDH (Zach performs locally)

1. On GitHub, open **HeavenzFire/HeavenzFire → Settings → Actions → Runners → New self-hosted runner**.
2. Select **Windows** and **x64**. Use the current download URL and one-time registration token shown by GitHub. The token expires; never paste it into chat, a workflow, or a commit.
3. Sign in to the dedicated standard Windows account. Open PowerShell in a new folder such as `C:\actions-runner`. Download and extract the runner package using the commands shown by GitHub's page.
4. Configure it using the URL and temporary token from that page. Add the two custom labels below; GitHub supplies the standard labels automatically:

   ```powershell
   .\config.cmd --url https://github.com/HeavenzFire/HeavenzFire --token <ONE_TIME_REGISTRATION_TOKEN> --labels zdh-8gb,heavenzfire-inference --work _work --unattended
   ```

   Do not add `--replace`; do not register duplicate runners with these labels.
5. Start it interactively with ` .\run.cmd ` and leave that terminal open. Interactive mode avoids installing a persistent service with unnecessary privileges. The runner must show **Idle** / **Online** in GitHub before a job can start.
6. Confirm Ollama is already running locally at `http://127.0.0.1:11434` and that `qwen2.5:0.5b` is installed. The workflows do not download models and do not print credentials.
7. If free physical RAM is below 2048 MB, Zach must close Chrome or other workload processes manually. The RAM gate checks for at least 2048 MB free and fails quickly if the threshold is not met, releasing the runner for the next queued job. Zach must close Chrome/workload processes manually and re-run; the workflow never terminates processes. Do not assume more than 8 GB total RAM.

## Queue and evidence behavior

GitHub schedules jobs to the single online runner one at a time. The runner automatically requests the next eligible job after the current job exits; this is the pickup mechanism, not a custom background queue. Workflows do not cancel earlier runs. Each workflow checks out the exact triggering SHA. The 16-role report records actual provider responses separately from simulated test fixtures; configured model names are not counted as inference evidence.
