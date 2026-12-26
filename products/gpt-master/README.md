# HeavenzFire GPT Master

**Status:** Development specification; not a release or security certification.  
**Owner:** HeavenzFire  
**Repository:** `HeavenzFire/HeavenzFire`  
**Development branch:** `feat/gpt-master-sovereign-ai-extension-20261226`

## Product intent

GPT Master is an independently operated AI command center: a Chrome-compatible extension backed by HeavenzFire's local inference gateway, model adapters, task orchestration, user-owned memory, and verifiable evidence.

The extension is the user interface. The local services are the execution and policy plane. Cloud model providers are optional adapters, never a mandatory dependency.

The goal is to exceed a single-chatbot workflow through model choice, local execution, browser and repository tools, durable work, independent verification, and transparent resource accounting. No claim of superior general reasoning is made until comparative benchmarks are independently run.

## Product principles

- Local-first and hybrid-capable; offline operation for supported local workflows.
- Zero telemetry by default. No analytics, tracking pixels, or hidden usage reporting.
- No arbitrary generation-count cap in HeavenzFire software.
- Hardware, storage, time, and explicitly selected provider terms remain real constraints.
- No silent cloud fallback, automatic paid fallback, or surprise spend.
- User-owned data, exportable memory, transparent retention, and recoverable task state.
- Explicit approvals for consequential browser, filesystem, GitHub, and external actions.
- Fail closed when identity, policy, approval, or evidence is missing.
- Claimed, inferred, unknown, and measured results remain distinct.

## Initial target users

1. Independent developers, researchers, and technical creators.
2. AI power users who need multiple model providers and local models.
3. Organizations requiring private or self-hosted AI workflows.
4. Security engineering teams conducting authorized defensive work.
5. Organizations with offline, hybrid, data-sovereignty, or continuity requirements.
6. Longer-term: UK public-sector and CNI environments, subject to formal assurance, procurement, and sector-specific requirements.

## Product modules

| Module | Responsibility |
|---|---|
| Chrome extension | Side panel, chat, model picker, task inbox, approval UI |
| Local gateway | Single caller-facing inference endpoint at `127.0.0.1:11800` |
| Provider adapters | Ollama, llama.cpp, and explicitly enabled remote APIs |
| Orchestrator | Durable queue, worker leases, retries, reconciliation |
| Trust layer | Approval policy, least privilege, hash-chained evidence |
| Memory | User-controlled local memory, export, retention, recovery |
| Creation adapters | Text, code, documents, image/video providers where configured |
| Verification | Independent checks, reproducible tests, provenance and evidence reports |

## Current repository starting points

The following are source branches, not merged dependencies. Their current branch heads and divergence must be checked before each integration.

| Source branch | Observed HEAD at inventory | Intended reuse |
|---|---|---|
| `feat/heavenzfire-browser-platform` | `556e1fdff08ce80ce75ba671b8d1edbcbea7b02b` | BrowserBridge, BrowserPlatform, orchestrator and trust primitives |
| `feat/heavenzfire-browser-fabric` | `4279bbe375ee8c3972461fdd0e6be8d045b0c275` | Browser Fabric plugin/MCP package and skill |
| `feat/desktop-browser-shell` | `0556af838965b1a34d241899418a1d7ab8a4cf7f` | Optional desktop shell and navigation policy |
| `feat/unified-inference-gateway-11800-20261222` | `ba1f753869910774118dc477c32fdcc04ddfa8ac` | Port 11800 implementation packet |
| `feat/local-orchestrator-durable-ledger-v1` | `121c6075fb7bf11e53a3e4e392457e58b52518de` | Durable task ledger and orchestrator tests |

These HEADs are inventory snapshots, not guarantees that the branches remain unchanged. No source branch is merged into this development branch automatically.

## Development entry points

- [Chrome extension](./extension/README.md)
- [Authenticated local gateway](./gateway/README.md)
- [Local PowerShell launcher](./Start-GptMaster.ps1) — requires the existing Inference Fabric on port 11820 and locally configured token/origin environment variables.
- [Integration evidence snapshot](./INTEGRATION-STATUS.md)

## MVP definition

A usable local MVP must:

- Install as an unpacked Chrome Manifest V3 extension.
- Connect only to the user's explicitly configured loopback gateway.
- Display gateway health and discover available models.
- Send and stream a chat request through a selected local model.
- Persist conversations and queued tasks locally with user-controlled retention.
- Expose task status and approval decisions.
- Operate without internet when using installed local models.
- Never silently route a local-only task to a remote provider.
- Include security, recovery, and integration tests with exact commit-bound evidence.

## Non-goals for the first MVP

- Claiming parity or superiority over every frontier model.
- Public multi-tenant hosting.
- Automatic execution of arbitrary code or shell commands.
- Unrestricted access to every browser tab, site, file, or GitHub repository.
- Government/CNI compliance claims or certifications.
- Publishing to the Chrome Web Store before explicit release approval.

## Evidence policy

Every release claim must identify repository, branch, full commit SHA, changed files, exact test commands, measured pass/fail/skip counts, CI run and job references, and unresolved limitations. Historical test claims do not prove the current branch passes.
