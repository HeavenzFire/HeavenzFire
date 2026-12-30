# Sophia Unified — Frankenstein core

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## What this is

Frankenstein is an integration spine for distinct AI seats. Sophia is the single form; the seats are organs with explicit capabilities, sovereignty classes, and honest status. This slice supplies a deterministic seat registry, task router, three-seat review assignment, explicit human authorization gate, ternary admission, disagreement-preserving ABSTAIN behavior, dry-run adapter packet, and hash-chained exportable ledger. Muse is an optional advisor only; it is never a route, dispatch, execution, collection, or signoff prerequisite.

It is **not** merged model weights, model extraction, model scraping, a live multi-model runtime, or an autonomous agent. A dry-run dispatch records a packet and explicitly sets `invokesAI: false` and `networkCalls: 0`. No seat is contacted.

## Seat registry

Statuses are conservative and describe only this repository/system baseline. GPT and the legacy Muse workflow persona are marked `briefed` with measurement `working` per the owner-provided baseline; the other seats are `unbriefed` with measurement `not-measured` in this system. These labels do not establish a live Muse avatar, a Zachary digital-mirror process, or any provider connectivity.

| Seat | Organ / responsibility | Sovereignty | Status |
|---|---|---|---|
| Muse (legacy workflow persona) | Optional creative-response perspective; distinct from legacy Muse avatar assets/prompts and from Zachary's digital mirror | Cloud | Optional advisor; not a required route dependency |
| Zachary Dakota Hulse digital mirror | Strategic reasoning, continuity, creative direction, and advisory review only; not a model-provider seat, verifier, approver, or executor | Owner-defined advisory profile | Not a live process; availability is not a route dependency |
| GPT | Builder legion: synthesis and implementation | Cloud | Briefed; measured working (owner-supplied baseline) |
| Gemini | Research and long-context | Cloud | Unbriefed |
| Qwen | Sovereign local reasoning; qwen2.5:3b on ZDH is owner-reported, not measured here | Local | Unbriefed |
| DeepSeek | Mathematics and adversarial reasoning | Cloud | Unbriefed |
| Microsoft Copilot | Windows-side workflows | Cloud | Unbriefed |
| Monica | Aggregator and tie-break support | Cloud | Unbriefed |
| Merlin | Aggregator and tie-break support | Cloud | Unbriefed |
| Copilot on GitHub | GitHub/repository workflow | Cloud | Unbriefed |
| Meta AI | Studio/media | Cloud | Unbriefed |
| Meta on Facebook | Separate Facebook surface seat | Browser | Unbriefed |
| Perplexity | Cited research | Cloud | Unbriefed |

## Identity distinction

The legacy Muse avatar identity and its historical prompts/assets are separate presentation material and remain separately governed; this routing module does not replace, delete, or grant authority over them. The `muse` seat is a legacy creative-response workflow persona and optional advisor, not the Zachary digital mirror. Zachary Dakota Hulse's digital mirror is a separate advisory profile, not a renamed Muse avatar, not a provider seat, and not an authenticated owner-approval credential.

## Routing and sovereignty

Supported task kinds: `build`, `verify`, `research-cited`, `research-long-context`, `math-adversary`, `local-private`, `windows`, `github`, `studio-media`, `social`, `tie-break`, and `record`.

Each route assigns three distinct seats: author, verifier, and adversary. If three distinct seats cannot be assigned, the route must abstain rather than reuse a seat. The current static roster has enough seats for all 12 task kinds. The independently assigned verifier is selected from the route; the optional mirror is not required to be online, respond, approve, or attest.

- Build: GPT authors, DeepSeek verifies, Perplexity adversarially reviews.
- Cited research: Perplexity authors, DeepSeek verifies, GPT challenges.
- Zachary Dakota Hulse’s digital mirror is distinct from the legacy Muse avatar identity/prompts and the local Muse workflow persona. It may offer optional strategic advice, continuity, creative direction, or advisory review. Its absence, timeout, disagreement, or refusal never blocks routing, execution, independent verification, evidence collection, or signoff.
- Private/local-only: Qwen-local is primary. Cloud seats receive admission `-1 DENY` unless the explicit `allowEgress` owner-approval flag is true. Without it, the overall route is `0 ABSTAIN`; a private task is never silently sent to cloud.
- Other task kinds are defined in the route table in `core.mjs`.

The `allowEgress` boolean is a caller-supplied gate, not cryptographic proof that Zach approved it. A positive seat opinion is marked verified only when its attestor exactly matches the route-assigned verifier and differs from the opinion seat; this is still an unauthenticated label, not cryptographic identity proof. Production use requires a separately authenticated owner-approval mechanism.

## Admission, approval, and consensus

Admission is ternary: `+1 ALLOW`, `0 ABSTAIN`, `-1 DENY`. A human approval ID is required before a dry-run dispatch packet can be recorded. Dispatch is a local state transition only; it never invokes an AI.

Seat opinions remain separate ledger events. Optional digital-mirror advice is recorded as `advisory_only` and is excluded from required-seat consensus. Conflicting required-seat decisions remain `abstain-disagreement` with decision `0`; no averaging, smoothing, majority shortcut, human override, or automatic tie-break can turn DENY/ABSTAIN into ACCEPT. A positive required-seat opinion is marked verified only when its attestor exactly matches the route-assigned verifier and differs from the opinion seat. The `opinionSatisfiesDependency()` predicate returns true only for such a verified +1 opinion; unverified output remains `review_required`. The attestor field is still operator-supplied and is not authenticated in this slice.

## Swarm16 staffing map

`SWARM16_STAFFING` maps each canonical Swarm16 role ID to one or more seat IDs. `mapSeatToSwarmRole()` resolves those IDs against this registry. The code imports no Swarm16 implementation and does not duplicate its role definitions or runner. Staffing compatibility is a proposed mapping, not proof a seat can perform a role live.

## Run it

Node.js 20+ is recommended for the test command and Web Crypto support.

From the repository root:

```sh
node --test UnifiedField/SophiaUnified/core.test.mjs
```

For a static browser run, serve the repository root with any static file server that you control and open `UnifiedField/SophiaUnified/index.html`. The page and `core.mjs` must remain at the same relative paths. No server-side API is required. A static host or GitHub Pages could host these files later, but Pages is **not enabled** by this work. Browser behavior and hosted deployment have not been independently measured.

## Authorized future seat connections

No adapter in this slice connects to a seat. Future integrations require Zach's explicit direction for each route and must use official APIs, authorized connectors, or browser paths he approves. Before enabling any adapter, record its terms/permissions, data boundary, credentials custody, egress policy, timeout/retry behavior, independent verifier, revocation path, and tests. Never put secrets in this repository. Local Qwen work must remain on the self-hosted side unless Zach explicitly authorizes egress for a specific task. Open-source model consolidation is a separate decision and requires license review and recorded compatibility; this project does not merge weights.

## Privacy and hybrid boundary

The module is pure deterministic logic with no network imports. The static UI has inline CSS and JavaScript plus a relative import of `core.mjs`; no CDN, analytics, telemetry, backend, or external asset is used. This unit does not call local-core endpoints, Ollama, PeerLink, or any inbound path to ZDH. Self-hosted infrastructure remains intended to be zero-telemetry with egress default-deny; enforcement of that wider posture is not measured by this unit. Private/sovereign work is routed local-first to Qwen and cloud admission is denied by default.

## Ledger and limitations

The SHA-256 hash chain records state transitions and binds the exported state snapshot to the final ledger entry. Same seed and same task input reproduce the same initial run ID and ledger hashes. This is tamper-evident against casual edits, not a signature, trusted timestamp, or immutable external anchor. An editor able to rewrite the full state and recompute the chain can forge it. Human approval IDs and attestor labels are not authenticated identities.

## Test status

The committed Node suite contains 17 tests. At the time of this commit, `node --test` has **not been run** in the build environment. Do not treat authored tests or static inspection as passing tests. Independent review is optional advice, not a merge or execution prerequisite. Record exact command, test count, pass/fail totals, runtime version, and exact HEAD SHA from actual CI or local execution. No CI result is claimed until a run for the final commit is observed.
