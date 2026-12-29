# Launch status: hosted Dots execution

`tools/swarm/launch-status.cjs` combines the locally signed 10k logical execution receipt with an explicit snapshot of the two required GitHub Actions runs. It does not start, retry, cancel, or otherwise mutate workflows.

## Inputs

Run from the repository root after collecting the launch artifacts:

```sh
node tools/swarm/launch-status.cjs ./artifacts/launch-10k ./artifacts/launch-status-runs.json
```

The first argument is the directory containing `receipt.json`, `receipt.sig`, `receipt-public-key.pem`, and `receipt-verification.json`. The second argument is a JSON status snapshot:

```json
{
  "runs": [
    {
      "id": "52524194526",
      "status": "queued",
      "conclusion": null,
      "url": "https://github.com/HeavenzFire/HeavenzFire/actions/runs/52524194526"
    },
    {
      "id": "52151447337",
      "status": "queued",
      "conclusion": null,
      "url": "https://github.com/HeavenzFire/HeavenzFire/actions/runs/52151447337"
    }
  ]
}
```

The required run IDs are fixed in the script. Missing IDs, invalid receipt/signature/hash evidence, failed/cancelled runs, or unrecognized states are blocked.

## Exit codes

- `0 launched`: receipt contents, SHA-256, Ed25519 signature, hash chain, and registry validate; both hosted runs are `completed` with `success`.
- `1 queued`: receipt validates; both required run IDs are present; no run has failed; at least one is `queued`, `in_progress`, `requested`, `waiting`, or `pending`.
- `2 blocked`: receipt validation fails, a run is missing or failed/cancelled, or a run state is unknown.

The status input is a point-in-time snapshot. Refresh it from GitHub Actions before making a release decision; do not treat an old queued result as current.

## Current observed run snapshot (2026-12-29)

- [52524194526 — Launch 10k Logical Dots](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52524194526): `queued`, no conclusion.
- [52151447337 — Dots Cascade 10000](https://github.com/HeavenzFire/HeavenzFire/actions/runs/52151447337): `queued`, no conclusion.

These are hosted-run states, not proof of a hosted runner having executed the jobs. Refresh both run records and confirm a runner has actually started before declaring hosted execution complete.

## Exact Zach release-gate steps

1. Open both run links above and refresh their status. Record each run's status, conclusion, and latest update time in the status JSON.
2. In the repository's Actions runner settings, confirm an eligible runner is online, idle, and assigned to this repository/workflow. If GitHub-hosted runners are used, confirm the repository has available Actions minutes/concurrency capacity and that the run has left `queued`.
3. If either run remains queued, inspect its GitHub Actions queue details and repository/org concurrency limits. Resolve runner availability or concurrency first; do not report a launch as completed while it is queued.
4. Once both runs complete successfully, download their artifacts/logs and verify the uploaded receipt/evidence. Refresh the status JSON and rerun `launch-status.cjs`; require exit code `0`.
5. Review the resulting receipt and CI evidence, including whether Ollama inference was actually available. A logical 10k run is not 10k model-inference calls.
6. **Main-branch decision remains Zach-only and pending.** Zach must explicitly decide GO or NO-GO after reviewing the evidence. Until Zach explicitly authorizes a separate main-branch change, keep all work on `hardbake/local-orchestrator-dots`; do not open, merge, or push a PR to `main`.

## Scope and safety

This status tool is read-only with respect to GitHub and the workflow system. It consumes a supplied status snapshot; it does not call the GitHub API. It makes no claim that queued runs have executed.
