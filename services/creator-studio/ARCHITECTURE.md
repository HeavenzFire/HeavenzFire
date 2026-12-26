# Creator Studio architecture

## Full product direction

Creator Studio is the local-first, self-hostable workspace for image, video, audio, code, and AI-assisted creation. The product is designed as one coherent creator service, while generation engines remain replaceable provider processes with explicit licensing, privacy, and capability declarations.

### Planned modules

- **Image:** local image engines, prompt/workflow composition, asset inspection, safe decoding, export and provenance.
- **Video:** frame/timeline composition, local render pipelines, FFmpeg subprocess integration where the selected build is LGPL/GPL-compliant and contains no nonfree components.
- **Audio:** local speech/audio generation and editing; model code and each model's weights are reviewed separately.
- **Code:** local editor and project workspace; Monaco may be integrated under MIT with notices preserved.
- **AI studio:** local model orchestration through Ollama or llama.cpp; model licenses and weight terms are independently checked.
- **Creator workspace:** asset library, non-destructive revisions, export manifests, local projects, job queue, and accessibility.
- **Self-hosting:** Docker deployment, persistent local volumes, loopback control plane, optional isolated provider processes, and operator-enforced egress denial.

## Runtime boundaries

1. HTTP/CLI layer validates bounded input and submits typed jobs.
2. SQLite job store owns lifecycle and idempotency.
3. Provider registry resolves a provider by explicit ID and supported media type.
4. Provider adapter declares ID/version, network policy, and retention policy.
5. Artifact store writes bytes atomically under the configured data directory and records SHA-256.
6. OASIS remains the image-library and existing image-generation lifecycle integration point. A future OASIS adapter should map image outputs into its verified import/cache flow rather than duplicate its database or image index.

### Job states

`queued -> running -> succeeded | failed`

Jobs are immutable by idempotency key. Reusing a key for different request data is a conflict. Failed jobs are terminal in this initial slice; explicit retry/cancellation and distributed scheduling are later work.

### Provider interface

A provider declares:
- stable `provider_id` and `provider_version`;
- supported media types;
- `network_policy="none"` and `data_retention="none"` for this local-only runtime;
- a synchronous `generate(prompt, media_type, config)` operation returning bytes and a declared output media type.

No provider is loaded from a URL or auto-discovered from the network. External adapters are intentionally absent. A future adapter must be installed locally, reviewed for license and weight terms, registered explicitly by the operator, and separately isolated at the OS/container level.

## Zero-telemetry guarantees

- No telemetry or analytics code exists.
- Configuration hard-rejects telemetry enabled.
- External providers default off and configuration hard-rejects enabling them in this release.
- No network client, DNS lookup, remote URL fetch, or outbound call is implemented.
- The HTTP server binds to loopback only and rejects non-loopback bind addresses.
- No CORS headers are emitted.
- Prompts and artifacts remain in the configured local data directory.

These are code-level guarantees, not proof of host-level isolation. Docker/firewall policy must deny egress independently.

## License map and lawful integration plan

No third-party implementation or asset is vendored by this slice. Proposed integrations are separate-process or adapter boundaries:

| Component | License/terms to re-check at adoption | Intended boundary |
|---|---|---|
| Open WebUI | BSD-3-Clause plus branding requirements | Optional separate deployment; preserve notices and branding terms |
| ComfyUI | GPL-3.0 | Separate process; no code copied into this service |
| InvokeAI | Apache-2.0 | Separate process/provider adapter |
| Ollama / llama.cpp | MIT | Local process/API adapter; model weights reviewed separately |
| OpenTofu | MPL-2.0 | Deployment automation; do not substitute Terraform BSL |
| Valkey | BSD-3-Clause | Optional separate cache; do not substitute Redis RSAL/SSPL |
| OpenSearch | Apache-2.0 | Optional separate search service; do not substitute Elastic SSPL |
| FFmpeg | LGPL/GPL depending on build and enabled components | Subprocess; select compliant build without nonfree components |
| Whisper | MIT code; model weights have separate terms | Local process adapter; audit each weight set |
| Monaco | MIT | Optional editor integration; preserve notices |
| AFFiNE | MIT core with enterprise carve-outs | Optional workspace integration; inspect exact modules |
| n8n | Sustainable Use License | Not treated as open source; not embedded or redistributed |

Model weights, datasets, fonts, codecs, plugins, and trademarks require their own provenance and license review. This table is a planning map, not legal advice or a substitute for version-specific diligence.

## Security and failure model

- Input length and request-body size are bounded.
- Media types are allowlisted.
- Provider outputs are byte-bounded and SHA-256 recorded.
- Artifacts use generated filenames; user prompt is never used as a path.
- Provider exceptions become stable error codes; raw exception text is not exposed in API responses.
- A process restart marks in-flight jobs failed as interrupted.
- The loopback HTTP API is not an authentication boundary for multi-user hosts; do not bind it publicly.
