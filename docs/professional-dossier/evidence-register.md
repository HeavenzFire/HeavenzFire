# Professional Dossier — Evidence Register

**Repository:** `HeavenzFire/HeavenzFire`  
**Evidence branch:** `ternary/gemini-wire`  
**Evidence HEAD:** `a9b83f7b11cfffcab9439b00de8dffebaeb9925a`  
**Dossier branch:** `docs/multimodel-dossier-20261228`

## Multi-model integration evidence

| Claim | Source | Classification | Boundary |
|---|---|---|---|
| API exposes authenticated mesh route | `services/heavenzfire-api/README.md`, `server.cjs` | IMPLEMENTED | Source/configuration evidence; live deployment not established |
| Muse defaults to local Ollama Gemma | `model-mesh.cjs`, API README | IMPLEMENTED | Muse is not established as a separate external service |
| Gemini adapter uses Google API | `server.cjs` | IMPLEMENTED | Key presence/validity must be checked in a controlled runtime |
| GPT adapter uses OpenAI Responses API | `server.cjs` | IMPLEMENTED | Key presence/model access/inference require runtime evidence |
| Four targets are dispatched in parallel | `model-mesh.cjs` | IMPLEMENTED | Configured targets are limited to four in this mesh |
| Failure results are retained | `model-mesh.cjs` | IMPLEMENTED | Must be exercised with controlled provider failures |
| Lexical agreement and synthesis preserve disagreement | `model-mesh.cjs` | IMPLEMENTED | Similarity is not factual verification |
| Gemini smoke test passed | Owner report, 2026-12-28 | OWNER-REPORTED | Attach exact current run and full SHA |
| Gemini executor workflow succeeded | Actions run `52377048971`, prior commit `50b5091ccdf726d035b18144bc61ac8a144962b8` | VERIFIED FOR THAT RUN | Not the same as current HEAD; not three-provider sign-off |
| All three providers execute and independently sign off in one run | No matching end-to-end artifact attached | UNKNOWN | Requires one captured live run and independent review |

## Source revision references

- `services/heavenzfire-api/README.md` blob: `cb482e5e94c155a529ae05b627727da41dcab44d`
- `services/heavenzfire-api/server.cjs` blob: `51eff56adb6baf4dba00c585cc3fe66dc6badff5`
- `services/heavenzfire-api/model-mesh.cjs` blob: `a2351a080a203c7d17b9909de73cf00e56fc21b7`
- `.github/workflows/gemini-agent.yml` blob: `8edfc7c4da5cda581fe3bbe219b24d8e746b064f`
- `.github/workflows/gemini-smoke.yml` blob: `b6bf870149a4b5a45d0436a05cc144ba5ebbdada`

## Required benchmark record

For every benchmark, record:

- repository, branch, full HEAD SHA;
- runtime/OS and dependency versions;
- exact command and fixture;
- run identifier and timestamp;
- number of tests, pass, fail, skipped, and retries;
- provider/model identity without secret values;
- per-provider and end-to-end latency (p50/p95/p99 where sample size supports it);
- successful/failed task counts;
- token/request usage and quota responses;
- recovery behavior after a controlled failure;
- independent reviewer and the exact artifact reviewed.

## Security review items

- Keep Gemini and OpenAI keys server-side; do not place them in client bundles or source.
- Confirm logs and error messages never include key values or authorization headers.
- Confirm loopback binding and authentication before local API use.
- Confirm remote-bind and strict-local-only configuration behavior before any network exposure.
- Review the existing security/provenance findings for related gateway projects before reusing any code or deployment assumptions.
- Never treat a successful smoke test as proof of production security or uptime.

## Promotion gates

1. OWNER-REPORTED → IMPLEMENTED: inspect exact source and configuration.
2. IMPLEMENTED → VERIFIED: reproduce with exact command and full revision.
3. VERIFIED → INDEPENDENTLY REVIEWED: a reviewer who did not author the implementation checks source, logs, and result artifacts.
4. INDEPENDENTLY REVIEWED → PORTFOLIO CLAIM: owner approves the wording and any public release.

No promotion occurs solely because a workflow is green.
