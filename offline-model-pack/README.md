# Q11 — Offline open-weight model pack

**Status:** implementation scaffold; model downloads and device execution are intentionally not performed by repository CI.

## Contract
- Self-hosted, local-first inference only. No hosted inference endpoints, telemetry, analytics, or automatic model downloads.
- The pack never invokes `ollama pull`. Pulling is a separate, explicit operator action while online; evaluation and verification run locally afterward.
- No credentials are stored. No model weights are committed to Git.
- Ollama API access is restricted by this tool to `127.0.0.1` / `localhost`.
- Model license terms are model-specific. Review and accept each license before downloading or redistributing weights.

## Hardware tiers (planning estimates, not guarantees)

| Tier | Host RAM | Suggested class | Quantization starting point |
|---|---:|---|---|
| Edge / low-memory | 4–8 GB | 0.5B–1.5B | GGUF Q4_K_M; keep context modest |
| Desktop entry | 8–16 GB | 1.5B–3B | GGUF Q4_K_M; Q5_K_M if memory permits |
| Desktop standard | 16–32 GB | 3B–7B | Q4_K_M or Q5_K_M; Q8_0 only with headroom |
| Workstation | 32–64+ GB | 7B–14B+ | Q5_K_M / Q8_0 after measured fit testing |

Memory estimates must include runtime, KV cache, context length, and concurrent processes. GPU VRAM is a separate constraint; CPU offload is valid but slower. Do not infer actual quantization from an Ollama tag name. Record the quantization from the model's source metadata or GGUF metadata.

## Initial catalog
See `models.json`. It lists candidate Ollama tags and license review notes, not downloaded or verified artifacts. Qwen2.5 candidates use Apache-2.0 model licensing; Gemma 3 uses Google's Gemma terms and requires separate review. Check each upstream model card and current Ollama library entry before use. Candidate tags may change; do not treat this catalog as an availability guarantee.

## Workflow

1. Review the model card/license and choose a model sized for the actual device.
2. While connected, explicitly run `ollama pull <model:tag>`. This is the only network-dependent step and is never automated by this pack.
3. Disconnect networking (or use a physically/network-policy isolated machine).
4. Run local integrity verification:

   ```powershell
   py -3 offline-model-pack/pack.py verify
   ```

   ```bash
   python3 offline-model-pack/pack.py verify
   ```

5. Run local inference evaluations against the Ollama loopback API:

   ```bash
   python3 offline-model-pack/pack.py eval --model qwen2.5:1.5b
   ```

6. Save evidence:

   ```bash
   python3 offline-model-pack/pack.py verify --write-evidence
   python3 offline-model-pack/pack.py eval --model qwen2.5:1.5b --write-evidence
   ```

Evidence filenames: `evidence/Q11_<UTC timestamp>_<verify|eval>.json`. Reports include the repo/branch/commit only when supplied via environment variables; they do not contain prompts beyond the fixed public test prompts, credentials, or personal data.

## What verification proves
- The local Ollama model manifest exists.
- Every referenced local model blob exists and its SHA-256 matches the digest encoded in its filename.
- The locally stored manifest's SHA-256 matches the model digest reported by the loopback Ollama API.
- Fixed prompts produce a non-empty local response and pass lightweight deterministic checks.

It does **not** prove model quality, safety, provenance of an untrusted initial download, absence of all host-level network traffic, or hardware compatibility. For stronger provenance, independently compare upstream signed/checksummed GGUF artifacts before importing them. Enforce offline operation with OS firewall rules or physical network isolation; this code does not modify firewall policy.

## Desktop blockers to record
- OS/build, CPU architecture and instruction support.
- Installed Ollama version and whether its service starts.
- RAM, free disk, GPU model/VRAM/driver, and available acceleration backend.
- Model tag, actual quantization (from GGUF metadata), context length, and observed peak memory.
- Whether the local Ollama API is reachable on loopback while external egress is blocked.
- Exact error text for download, load, OOM, unsupported backend, or model-manifest failures.

## Tests
Run `python -m unittest discover -s offline-model-pack/tests -v`. Tests use temporary files and mocked loopback calls; they do not download models or require Ollama.
