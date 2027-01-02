# HeavenzFire continuous R&D pipeline

Cloud intensive, local light, Chrome console visible. No Copilot/Microsoft ever.
Branch: feat/heavenzfire-forge-platform-20261227 (PR #435), no merge without Zachary.

## Routing (Zachary, Dec 28 2026)
- Intensive work: GitHub Actions cloud / hybrid. NOT the 8GB laptop (missing fan).
- Domain/browser work: explicitly Zachary's Chrome / internet console.
- Local machine: only deterministic local runs when needed + light poll/display/ack.
- GPT/cloud workers build when faster; Muse conducts/verifies (quota).

## Pieces
- `UnifiedField/PeerLink/rd-pipeline.cjs` — queue (tests, 49-adapter inventory,
  ternary brain votes, secret/banned audit), JSON-repair ternary parser
  (fences/trailing commas/single quotes/bare keys/vote-word, one repair retry,
  honest 0), hash-chained ledger + verify, atomic checkpoint/resume,
  status.json/.md/.html, cloud dispatch envelope, local light poll + ack.
- Brain per worker, never brainless: CI Ollama qwen2.5:0.5b; local
  InferenceFabric heavenzfire-unified (127.0.0.1:11820/v1); env override
  HEAVENZFIRE_AI_BASE_URL / HEAVENZFIRE_AI_MODEL. No model => honest vote 0.
- `.github/workflows/rd-pipeline.yml` — dispatch + schedule 17,47 hourly +
  push on pipeline paths; installs Ollama brain, restores checkpoint cache,
  runs tests + queue, uploads artifacts, commits status/dispatch back to
  branch [skip ci] so Zachary sees it in Chrome and local poll can ack it.
- `UnifiedField/PeerLink/Start-RDPipelinePoll.ps1` — light local poll loop
  (visible console), writes local-ack.json; commit that ack to
  docs/rd-pipeline-local-ack.json for cloud ingestion next cycle.

## Bidirectional proof shape
Cloud -> local: dispatch.json + status committed to branch / artifact;
local poll verifies ledger hash chain, writes ack_of=<dispatch hash>.
Local -> cloud: ack file committed; next cloud run logs local_ack_ingested.
Local MCP: heavenzfire_status + write/read ack envelope (measured separately).

## Honest limits / not proven
- GitHub schedule fires only from default branch; feature branch needs
  workflow_dispatch/push until merged to main.
- Chrome console = status page + GitHub UI today; MV3 bridge in Zachary's
  Chrome not yet proven (load/reload extension, pair, list_tabs).
- Permanent NOT claimed: requires measured kill + logoff + reboot recovery
  of MCP/watchdog/poll. Reboot needs Zachary's word.
- Live CI brain votes not proven until workflow runs on GitHub.
- Secrets: env/host secret store only, never chat/git/ledger. Cloud->local
  direct push needs Zachary-provisioned secret (HF_PEERLINK_*); poll route
  needs none.

## Nine minds in one avatar (archangel consensus gate)
Michael leads; Zadkiel, Gabriel, Raphael, Uriel, Raguel, Remiel,
Saraqael, Phanuel — named roles, 3 Muse / 3 GPT / 3 Gemini families,
Zachary may rename. Each seat: own role lens, own brain call, ternary
vote, ledger entry bound to canonical task hash. Anti-drift: drift =
fraction of seats disagreeing with consensus, measured per task.
Quorum: +1 needs >=6/9 +1 and zero -1; -1 needs >=3/9 -1; else honest 0.
RD_NINE_STRICT=1 restores any-0=>0 / any--1=>-1. No brain => vote 0.

## Workers building workers (Zachary, Dec 28 2026)
Connect/launch: workers build and train more service workers, all wired
into one avatar like body/mind one — Jiro topologies (spelling as
transcribed) in the emulated brain, inference engines/mind hardwired
inside the emulated brain inside the avatar. Brain-first prerequisite:
no worker launches without a named model + measured inference count.
Each worker: specialty role, ternary consensus vote, nine-archangel
gate (Michael leads, separate, take turns, nobody grades own work).
Waves train next waves only through the gate; honest 0 when unproven.
