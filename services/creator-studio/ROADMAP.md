# Creator Studio roadmap

## Slice 1 — local service foundation (this branch)
- [x] Typed media routing for image/video/audio/code/text.
- [x] SQLite jobs, provider registry, local artifact store, loopback API and CLI.
- [x] Hard-off telemetry and external-provider configuration.
- [x] Offline mock and a real local creator-authored text/code artifact path.
- [x] Unit/integration tests and minimal self-host container.
- [ ] OASIS image-provider adapter after the native-media PR's merge/review state is resolved.

## Slice 2 — native media engines
- [ ] Integrate the separately developed OASIS procedural image/video provider without duplicating its implementation.
- [ ] Add actual local image model adapter (weights and license verified; GPU/CPU requirements declared).
- [ ] Add video frame/timeline renderer and standards-compliant export.
- [ ] Add local audio pipeline and speech adapter with model-specific weight review.
- [ ] Add robust image decoding/sanitization and media metadata handling.

## Slice 3 — creator workspace
- [ ] Project manifests, non-destructive edit graph, asset browser backed by OASIS.
- [ ] Monaco code editor integration with MIT notice.
- [ ] Audio/video timeline, image layers, batch operations, keyboard accessibility.
- [ ] Export bundles with hashes, provenance, and reproducible settings.

## Slice 4 — local AI studio
- [ ] Ollama/llama.cpp adapters with explicit model selection and license/weight manifest.
- [ ] ComfyUI and InvokeAI separate-process adapters; no GPL code copied into the service.
- [ ] Provider sandboxing, resource limits, cancellation, queue fairness, and capability probes.

## Slice 5 — self-host distribution
- [ ] Hardened Compose profile, non-root containers, read-only root filesystem, resource limits.
- [ ] Reproducible builds, SBOM, dependency/license inventory, signed release artifacts.
- [ ] Optional Valkey/OpenSearch integrations only when scale justifies them.
- [ ] Independent privacy/security review and documented backup/restore.
