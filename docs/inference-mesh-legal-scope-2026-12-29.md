# InferenceMesh legal-scope verification

**Decision state:** evidence classification PASS; adapter/model/provider use HOLD.  
**Repository:** `HeavenzFire/HeavenzFire`  
**Target:** `hardbake/local-orchestrator-dots` only.  
**Evidence baseline:** `7afd8aeb51128a7aa4f57673b035b9bd7f233142`.  
**Current hardbake head observed before this correction:** `fc9ca75df2a0448914562631b47c764b83967efd` (four later workflow-marker-only commits; this correction branches from that head).

## Zach approval and its boundary

Zachary Dakota Hulse's existing project authorization is recorded in `artifacts/inference-mesh/project-authorization-2026-12-29.json` and `owner-authorization-2026-12-29.json`. It authorizes project integration and evidence collection. The current instruction authorizes verification, this evidence-classification correction, and merge to `hardbake/local-orchestrator-dots` only.

This is **not** an independent legal opinion, a copyright license for adapter code, a third-party model grant, provider/API approval, or permission to use, redistribute, sublicense, or deploy models or outputs. It does not override any upstream or provider terms. No `main` branch was written in this correction.

## Eight repository checks

All eight repositories were independently queried through repository metadata: each is **private** and has default branch `main`. The current `main` root LICENSE, `adapters/LICENSE`, and `legal/evidence.json` were inspected. The same `adapters/LICENSE` fail-closed notice is present in all eight: Git blob `4ae535efb68b080966b243acacd0207112fe32d1`, SHA-256 `c4692faee6aa1e392e35fb01c24ad07a5ddc24e5abea6633a65aa3b2b58f8363`, 703 bytes. It states that no permission is granted for adapter code until the copyright holder and an authoritative license are established.

| Repository | Root LICENSE evidence | Adapter directory | Model/provider scope |
|---|---|---|---|
| `hf-inference-ollama` | MIT; pinned Ollama source revision `213dce9551b99ccf679f8b31fb5c095c3a46ae50`; SHA-256 `5934ed2ce0d15154bcdb9c85203210abac0da4314af34081e36df4599f90b226` | UNLICENSED; no adapter use | Exact model/revision, dataset and tokenizer rights pending |
| `hf-inference-llama-cpp` | MIT; pinned llama.cpp revision `2bbde6cd123cb9e344cb7fe4f58746c7f28a204d`; SHA-256 `94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d` | UNLICENSED; no adapter use | Exact model/revision, dataset and tokenizer rights pending |
| `hf-inference-whisper` | MIT; pinned whisper.cpp revision `c331e9ca30b539cb5104150cabd654b6d6cd011c`; SHA-256 `94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d` | UNLICENSED; no adapter use | Exact model/revision, dataset and tokenizer rights pending |
| `hf-inference-embeddings` | Apache-2.0; pinned sentence-transformers revision `a664e91a001764b7ec2e9cc5fe90d0f3d7a4c0ea`; SHA-256 `624b030fd62b8b989dd502d5bb6322cbc0dbb524ab9c9708f32efe33d7275735` | UNLICENSED; no adapter use | Exact model/revision, dataset and tokenizer rights pending |
| `hf-inference-openai-compat` | Proprietary all-rights-reserved notice; no use grant | UNLICENSED; no adapter use | Actual provider identity and model rights not established |
| `hf-inference-supplied-gpt` | Proprietary all-rights-reserved notice; no use grant | UNLICENSED; no adapter use | OpenAI terms metadata reported, pending human review; exact model/output rights pending |
| `hf-inference-supplied-gemini` | Proprietary all-rights-reserved notice; no use grant | UNLICENSED; no adapter use | Google Gemini terms metadata reported, pending human review; exact model/output rights pending |
| `hf-inference-supplied-muse` | Proprietary all-rights-reserved notice; no use grant | UNLICENSED; no adapter use | Provider identity unresolved; no provider or model use |

The four MIT/Apache-2.0 captures support only use of the upstream runtime repository source under those source licenses. They do **not** license the separately scoped adapter directory, model weights, model revisions, datasets, tokenizers, or outputs. The four proprietary root notices grant no use. The adapter directory notice blocks use for all eight.

## Provider evidence

- **Supplied GPT:** `legal/evidence.json` reports OpenAI Service Terms (SHA-256 `81b1f8d4d053a6c6083d5a88a8268e96c35f14c28d29dd22896e80971b646db7`, 406,734 bytes) and OpenAI Services Agreement (SHA-256 `00f8c89c0a565d66954550faba00bb293a328e33c929ce78bec83bb15ca136c2`, 537,444 bytes). The evidence points to local `C:\\tmp\\hf-legal-evidence\\...` paths; those raw bytes are not in the repository artifact and were not independently re-hashed here. Human review remains pending.
- **Supplied Gemini:** the evidence reports Gemini API Additional Terms (SHA-256 `2ee4d581ed5ce3f23d1799b5bfed73c25801b7ddddc4f2585bbdb5fe63e6dd22`, 65,198 bytes), likewise at a local `C:\\tmp\\hf-legal-evidence\\...` path, not repository-verifiable here. Human review remains pending.
- **Supplied Muse:** provider identity is unresolved; no terms can be approved.
- **OpenAI-compatible adapter:** no concrete provider identity is established; do not infer OpenAI use from the adapter name.

All provider permissions remain false. Reported terms metadata is not approval.

## Corrected gate semantics

The earlier report's `scopedSourceApprovals: 8` conflated root repository notices with adapter-code permission. The corrected validator now reports:

- Root upstream runtime source-license scope: **4**
- Adapter-directory source use allowed: **0**; adapter notices pending: **8**
- Model use allowed: **0**; model rights pending: **8**
- Provider use allowed: **0**; provider scopes pending: **4**
- Model pulls, provider calls, network calls, and spend: **0**

A validator result of `PASS` means only that evidence and scope classification are internally consistent. It is **not** a legal clearance or deployment approval.

## Pre-existing private-repository branch history

The existing `private-repo-provisioning.json` records the eight adapter PR #9 changes as merged to each private repository's default `main` branch (and zero merged to the named adapter hardbake branch). Those are pre-existing recorded merges, not writes made by this correction. This work does not alter any private repository or any `main` ref. The recorded merge SHAs are:

- Ollama: `83b79612cae2ca4af7cde5e571e105b1c3552860`
- llama.cpp: `373a9f2a9886a8c2550e6246fc3b463d5d738887`
- OpenAI-compatible: `5c5bb8995b89a6219cdd28794c092a742ceee3a5`
- Whisper: `6af9f1d8f7d549fc76e894294a8dd7d741748c4a`
- Embeddings: `3bddb4f28c5807bc3ffbb8686a0dac2390fd6c35`
- Supplied GPT: `8d1993e3abcbaeb3c2e13e1692ba607b602a5d62`
- Supplied Gemini: `bf6909f5f2b72b8d08a43d41688d505e3aabd863`
- Supplied Muse: `acad1880664be17524103ea8367e7fbac11ae2cd`

## Exact-head gate evidence

At `7afd8aeb51128a7aa4f57673b035b9bd7f233142`:

- Cascade run `52678097690`: all **120/120 shard jobs** succeeded; aggregate cascade proof job `163031098405` succeeded and artifact `18210897777` reports six waves, 120 shards, 10,000 unique logical records. Its execution kind is explicitly a logical shard/file audit, not live agent execution. The overall workflow failed because final-head-proof job `163031198043` failed: the readiness envelope kept cascade, swarm lifecycle, and live-inference gates false.
- Native run `52678097623`: native tests job `163025263644` and signed receipt job `163025750797` succeeded; receipt artifact `18210566883`.
- Legal run `52678097573`: job `163025263545` succeeded; artifact `18209893343` reported eight checked source scopes but zero model/provider use and eight third-party-rights items pending. Its provisioning result was GAP.
- Live run `52678097643`: workflow succeeded but artifact `18210337431` is GAP, with zero live inferences/tokens and no configured local runtime/model.
- Freeze run `52678097792`: job `163025264219` was still in progress at collection; full regression and later attestations were not complete.

At the later observed hardbake head `fc9ca75df2a0448914562631b47c764b83967efd`, legal run `52681213068` succeeded with artifact `18212021307`, fail-closed adapter tests `52681213049` succeeded, while cascade `52681213064` was queued, freeze `52681213053` was in progress, and Native signed receipt job `163035802368` was queued. These statuses are not substituted for the corrected PR's own checks.

## Signoff

**Legal/use signoff remains HOLD.** The evidence classification can pass while adapter, model, provider, live-inference, and production-freeze gates remain blocked or incomplete. No model weights, provider calls, repository pulls, secrets, or spend are authorized by this record.
