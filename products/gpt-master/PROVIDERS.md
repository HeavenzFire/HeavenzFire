# Model Provider Strategy

## Decision

Use a local-first adapter architecture. Ollama and llama.cpp are the initial local backends. Remote APIs are optional, individually disabled by default, and selected only by the user.

## Provider comparison

| Option | Deployment | Strengths | Trade-offs | GPT Master role |
|---|---|---|---|---|
| Ollama | Local daemon; optional hosted models | Simple model lifecycle, local model inventory, API compatibility, Windows/macOS/Linux support | Model quality and throughput depend on hardware and chosen weights; local API needs gateway protection | First local backend |
| llama.cpp | Local server/runtime | Broad quantized GGUF support, CPU/GPU flexibility, OpenAI-compatible server surface | More operational tuning; capabilities vary by build/model | Second local backend and portability path |
| OpenAI API | Hosted | Frontier model access and multimodal/tool capabilities depending on model/API | Requires network and account; provider retention and service terms apply; paid usage possible | Optional adapter, never default |
| Anthropic API | Hosted | Strong reasoning/coding options and tool-use APIs depending on model | Requires network/account; standard API retention and eligible zero-retention arrangements vary by feature/contract | Optional adapter |
| Google Gemini API | Hosted | Multimodal and long-context model options depending on API/model | Requires network/account; data controls and feature retention vary | Optional adapter |
| Other compatible APIs | Hosted or self-hosted | Provider diversity and portability | Compatibility, reliability, data handling, and quality vary | Plug-in adapter after review |

## What matters more than provider branding

Every model is registered with measured capabilities:
- reasoning and coding benchmark results;
- context length verified for the deployed model;
- vision/audio/image generation support only when actually tested;
- tool-call behavior and schema adherence;
- latency, tokens/second, peak RAM/VRAM, CPU/GPU load;
- failure rates and deterministic replay characteristics;
- license, acceptable-use terms, and redistribution restrictions;
- data location, retention, training use, and deletion options.

Do not assume API compatibility means feature parity. The adapter must expose only capabilities that pass tests.

## Data handling comparison (verify before each release)

- Ollama local inference can run against a local daemon; no remote transfer is required for a strictly local configuration. Ollama also offers cloud functionality, which must be treated as a separate remote provider.
- llama.cpp can serve local models through its own server interface; network exposure must remain restricted to loopback unless a separate authenticated deployment design is approved.
- OpenAI states API/business inputs and outputs are not used for model training by default, but API abuse-monitoring and application-state retention may apply; some eligible organizations/features may have Zero Data Retention arrangements.
- Anthropic documents a standard 30-day backend deletion period for API inputs/outputs, with exceptions and separate zero-data-retention arrangements/feature eligibility.
- Google Gemini data controls must be checked for the exact API, billing tier, and feature before enabling it.

No provider should be described as zero-telemetry or zero-retention without confirming the exact contract, feature, region, and current documentation.

## Routing policy

1. User chooses local-only, remote-allowed, or a named provider.
2. Local-only requests never fall back to cloud.
3. Remote provider activation requires an explicit enable action and data-transfer notice.
4. Cost estimates and provider limits are displayed before paid calls where supported.
5. No automatic paid fallback, quota evasion, or credential sharing.
6. Provider failure returns a visible error or queues work locally; it does not silently change provider.
7. Keep provider IDs and model IDs in evidence records, but never store API keys in task logs.

## Official references

- Ollama documentation: https://docs.ollama.com/
- llama.cpp project and server: https://github.com/ggml-org/llama.cpp
- OpenAI API data controls: https://developers.openai.com/api/docs/guides/your-data
- OpenAI business data privacy: https://openai.com/business-data/
- Anthropic API data retention: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention
- Anthropic commercial data retention: https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data
