# Visible console seat runner (up to 48 GPT seats, one view)

`seat-runner.cjs` — up to 48 GPT seats (`gpt-01`..`gpt-48`) continuously
pulling real work from one queue, all visible in one console view
(`renderConsole()` / `--watch` redraws the same screen; no tab/window sprawl).

- **Real work, no zombies:** a seat shows `RUN task#slot` only while holding
  an acked job; idle seats say `idle`. Every job acks in the ledger.
- **Ternary:** each task = 3 blind sub-jobs; consensus any -1 reject,
  any 0 unknown, else +1. Artifact JSON per task with evidence hashes.
- **Backend (existing, not new):** Zachary's Inference Fabric
  `http://127.0.0.1:11820/v1` (canonical OpenAI-compatible, loopback-only;
  gateway facade `11800/v1`, Ollama/llama.cpp behind it; model
  `heavenzfire-unified`). No provider key needed or used — nothing for a
  provider to revoke. Override `HEAVENZFIRE_AI_BASE_URL`/`HEAVENZFIRE_AI_MODEL`.
  A key (`HEAVENZFIRE_API_KEY`/`OPENAI_API_KEY`, env only, never logged) is
  required only for a non-loopback base; missing then = honest vote 0.
  Honest limit: no owner/custom key unlocks OpenAI GPT; the fabric serves
  Zachary's local models.
- **Checkpoint/resume:** atomic JSON state; completed tasks never re-run,
  in-flight slots re-queue on resume.
- **Scope gate:** tasks naming a target need owner scope (tool-adapters).
- **Continuous:** `--continuous` polls the queue until stopped.

## Run (visible, Zachary's one PowerShell)
```powershell
.\UnifiedField\PeerLink\Start-SeatRunner.ps1 -Seats 48 -Enqueue "Verify X" -Continuous
.\UnifiedField\PeerLink\Start-SeatRunner.ps1 -MeasureLocal   # pipeline measure, labeled not-live
node seat-runner.cjs --measure --seats 48                    # live fabric measure (no key)
```

## Measured 2026-12-28 (local pipeline transport, labeled live:false)
48 seats, 16 tasks x3 = 48 sub-jobs, acked 48, completed 48, artifacts 16,
ternary +1:16, wall 16ms, ~3074 jobs/sec local pipeline. Each seat ran
exactly 1 job.
Tests: `node --test seat-runner.test.cjs` 7/7.
