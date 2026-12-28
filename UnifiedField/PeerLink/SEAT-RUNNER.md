# Visible console seat runner (up to 48 GPT seats, one view)

`seat-runner.cjs` — up to 48 GPT seats (`gpt-01`..`gpt-48`) continuously
pulling real work from one queue, all visible in one console view
(`renderConsole()` / `--watch` redraws the same screen; no tab/window sprawl).

- **Real work, no zombies:** a seat shows `RUN task#slot` only while holding
  an acked job; idle seats say `idle`. Every job acks in the ledger.
- **Ternary:** each task = 3 blind sub-jobs; consensus any -1 reject,
  any 0 unknown, else +1. Artifact JSON per task with evidence hashes.
- **Keys:** `OPENAI_API_KEY` from host secret store env only; never logged,
  never in ledger/checkpoint/artifacts. Missing key = honest vote 0.
- **Checkpoint/resume:** atomic JSON state; completed tasks never re-run,
  in-flight slots re-queue on resume.
- **Scope gate:** tasks naming a target need owner scope (tool-adapters).
- **Continuous:** `--continuous` polls the queue until stopped.

## Run (visible, Zachary's one PowerShell)
```powershell
.\UnifiedField\PeerLink\Start-SeatRunner.ps1 -Seats 48 -Enqueue "Verify X" -Continuous
.\UnifiedField\PeerLink\Start-SeatRunner.ps1 -MeasureLocal   # pipeline measure, labeled not-live
node seat-runner.cjs --measure --seats 48                    # live GPT measure (needs key)
```

## Measured 2026-12-28 (local pipeline transport, labeled live:false)
48 seats, 16 tasks x3 = 48 sub-jobs, acked 48, completed 48, artifacts 16,
ternary +1:16, wall 16ms, ~3074 jobs/sec local pipeline. Each seat ran
exactly 1 job. Live GPT speed requires Zachary's key in env — not yet proven.
Tests: `node --test seat-runner.test.cjs` 6/6.
