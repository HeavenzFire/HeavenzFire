# HeavenzFire InferenceMesh

A fail-closed catalog and adapter contract for local inference engines plus signed, owner-supplied GPT/Gemini/Muse result samples.

## Engine catalog

Ollama, llama.cpp, vLLM, SGLang, Hugging Face TGI, LocalAI, generic OpenAI-compatible loopback services, Transformers-backed local workers, ONNX Runtime-backed local workers, Whisper, and embeddings (Sentence Transformers-compatible service).

The catalog distinguishes source-code license from model-weight license. Model weights, datasets, tokenizers, and fine-tunes are reviewed individually; no license is inferred from the runtime. No weights are vendored or downloaded by this integration.

## Runtime security

- Explicit engine selection is mandatory; there is no default engine or deterministic fallback counted as inference.
- HTTP adapters accept loopback endpoints only (127.0.0.0/8, ::1, localhost).
- No credentials in endpoint URLs; no cloud endpoints or automatic external fallback.
- No adapter downloads models, clones repositories, or invokes shell commands.
- GPT/Gemini/Muse are supplied-result-only: a caller supplies an Ed25519-signed receipt; this module never calls those providers.
- A supplied receipt is counted as inference only after provider, payload hash, assignment/event counts, and Ed25519 signature verify.

## Existing HeavenzFire assets found

- `HeavenzFire/ollama` — public, MIT inference-runtime source.
- `HeavenzFire/llama.cpp` — public, MIT inference-runtime source.
- `HeavenzFire/llama` — public, deprecated Llama 2 loader example; its README points to Meta's consolidated repos and requires acceptance of Meta's model terms. It is not an engine and weights are not vendored.
- `HeavenzFire/OpenSourceAIHub` — private model-discovery/integration hub; documents Ollama inventory, Hugging Face discovery, and a local pipeline. It is not an engine.
- `HeavenzFire/Muse-Capsule` — public Muse capsule and Ollama Modelfile/local agent; not an independent inference engine.
- `HeavenzFire/Somi` — public local-agent framework built around Ollama; not an independent inference engine.

Private adapters for vLLM, SGLang, TGI, LocalAI, Transformers, and ONNX Runtime are merged into their respective private repositories (merge SHAs are recorded in `private-repo-provisioning.json`). `OpenSourceAIHub`'s loopback bridge PR is also merged. Eight additional private targets remain not-created: Ollama, llama.cpp, OpenAI-compatible, Whisper, embeddings, and supplied-result sample repositories for GPT, Gemini, and Muse. GPT-only provisioning was requested, but the connected GitHub toolset exposes no repository-creation action or GPT provisioning route; no repository is marked created without GitHub confirmation. No source or model weights were cloned, pulled, or downloaded.

## Run tests

```powershell
node --test UnifiedField/InferenceMesh/test.cjs
```

## Provisioning

Preview private target repo names:

```powershell
.\provision-private-repos.ps1 -WhatIf
```

Create empty private integration repositories only after reviewing the manifest and explicitly running the script:

```powershell
.\provision-private-repos.ps1
```

The script requires an already-authenticated GitHub CLI session. It does not clone, pull, or copy upstream source or weights.
