# All-Lanes Execution Packet — 2026-12-27

Owner: Zach. Branch-only: `hardbake/local-orchestrator-dots`.
Hard gates: **no spend, no send, no delete, no merge, no external deploy without Zach's exact approval of that specific step.**

## Measured counts (not targets)

| Metric | Measured | Target |
|---|---:|---:|
| Queue items (`wardenclyffe_sim/CONTINUITY-QUOTA-QUEUE.json`) | 233 | drain in slices |
| Workers running | 0 | ramp below |
| `active_slice` | null | 1 leased slice |
| Dots running | 0 | 144 logical Dots |
| Swarm agents running | 0 | 500 logical agents |
| RAM in use by fleet | unmeasured (no local runtime access from browser) | audit within 50-60 GB budget |

A count is only "running" with a fresh heartbeat (<60 s), a held lease, and an in-progress slice ID. Logical agents/Dots are time-sliced tasks over a capped number of model processes — never 144/500 simultaneous model instances.

## Lane 1 — Runtime auth: local Ollama first (no credentials)

1. One local seat first: Ollama on loopback only (`127.0.0.1:11434`), never LAN/internet. No API key, no account, no spend.
2. Worker loop: claim one queue slice under a lease -> run locally -> write result + heartbeat -> commit to this branch only (single-writer queue; workers write per-slice result files).
3. Wire existing code: `ollama.py`, `fleet.py`, `dots.py`, `continuity_seat.py`, `status.py`, `ram.py`, `queue.py`, `git.py` in this directory.
4. Proof gate: 1 seat, 1 slice, result committed, heartbeat visible, RAM sampled. Then ramp 1 -> 12 -> 48 -> 144.

## Lane 2 — 144 Dots local

144 logical Dot identities: role, slice lease, heartbeat, result path. Concurrency = min(144, RAM budget / per-worker RSS, CPU threads). Dots queue; they do not each load a model.

## Lane 3 — 500 swarm

500 logical agents as queued tasks over the Dot pool, admitted by a token bucket tied to measured RAM/CPU. Admission stops if free RAM falls below a 10 GB floor. Each agent emits id, slice, start/end, model, tokens, result path, status. Measured running = heartbeat <60 s, via `status.py`, committed to this branch.

## Lane 4 — RAM 50-60 GB audit

Sample before/during ramp: model weights + KV cache + per-worker RSS x concurrency + OS reserve. Record total/free RAM, Ollama RSS, worker RSS p50/p95, swap. Pass = fleet peak <=60 GB, >=10 GB free, no swap thrash. `ram.py` is the instrument; numbers get committed, not estimated.

## Lane 5 — GitHub streaming, branch-only

Output streams as commits to `hardbake/local-orchestrator-dots` only: per-slice results, status snapshots, RAM samples. No merge, no force-push, no deletes.

## Lane 6 — Patent / licensing / government draft (draft only)

Nothing sent or signed: invention summary, inventor/assignee placeholders, problem/solution, claim outline, prior-art search list, licensing term-sheet skeleton (field of use, exclusivity, royalty base, term, audit rights), government-program fit list. Not legal advice; a licensed patent attorney must review before filing or executing any license.

## Exact one-step authorizations needed from Zach

Reply with the ID(s) approved; each covers only that step.

- **A1 Local run:** "Approve A1: run the local Ollama seat and worker loop on my machine, loopback only, branch-only commits, no spend."
- **A2 RAM audit:** "Approve A2: run the local RAM/process audit and commit measurements to the branch."
- **A3 Worker credentials:** "Approve A3: issue scoped, revocable worker credentials (state scope/expiry)."
- **A4 Authenticated API:** "Approve A4: stand up the authenticated API (host, auth method, monthly cost cap)."
- **A5 Managed PostgreSQL:** "Approve A5: provision managed PostgreSQL (provider, region, monthly cost cap)." (Spend.)
- **A6 External model endpoints:** "Approve A6: use external model endpoints (providers/models, cost cap, data allowed to leave the machine)." (Spend + egress.)
- **A7 Patent attorney:** "Approve A7: engage a patent licensing attorney (name/firm, fee cap) to review the draft."
- **A8 Signature/filing:** "Approve A8: sign/file (named document) after attorney review."
- **A9 Government send:** "Approve A9: send (named document) to (named agency/program)."
- **A10 Merge:** "Approve A10: merge `hardbake/local-orchestrator-dots` into `main`."

Until A1 is approved and run on Zach's machine, measured running workers remain **0** — a browser session cannot start local processes, and no count here will claim otherwise.

## Correction — verified codebase (supersedes module names above)

Actual code in this directory: `orchestrator.cjs`, `worker-agent.cjs`, `worker-lease-registry.cjs`, `model-pool.json`, `model-pool.test.cjs`, `Start-HeavenzFire.ps1`, `Start-HeavenzFire.cmd`. Per its README: 16-role local role fleet, `maxParallel=1` today, model `heavenzfire-runtime:latest`, Ollama `http://127.0.0.1:11434`, health `http://127.0.0.1:18797/health`, logs in `runtime/`. CI pilot evidence (not a live local run): 100 mock worker processes, 51 peak running, 100/100 completed, 0 failures, 0 duplicates. Ramp therefore starts at maxParallel=1 and raises only with RAM-audit evidence; 144 Dots / 500 swarm remain logical targets, measured running today = 0.
