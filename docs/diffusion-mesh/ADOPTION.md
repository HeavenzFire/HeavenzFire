# HeavenzFire Diffusion Mesh: adoption and verification record

Reviewed: 2027-01-02

## Scope

Build a local-first provider boundary for image, video and audio diffusion runtimes. This is an inference-runtime acquisition lane, not a model-weight or training-framework collection.

The provider catalog distinguishes:
- **runtime**: executes denoising and generation;
- **serving runtime**: exposes requests and scheduling;
- **model library**: provides model pipelines/components but is not necessarily a production server;
- **workflow runtime**: executes graphs/workflows;
- **optimization library**: contributes kernels, quantization or caching but is not an engine.

A catalog entry is not evidence that the upstream source has been forked, that a local dependency is installed, or that a model can execute on this machine.

## Existing portfolio audit

The GitHub account already contains `HeavenzFire/InvokeAI`, `HeavenzFire/hf-inference-sglang`, and several text-inference repositories. The inspected `HeavenzFire/InvokeAI` history begins with an unrelated uploaded Flask application, not the upstream InvokeAI source tree; it is therefore **not counted as an InvokeAI fork or usable diffusion integration**. The presence of `hf-inference-sglang` is not evidence of SGLang Diffusion being installed or serving media requests.

No existing HeavenzFire repository matching stable-diffusion.cpp, FastVideo, LightX2V, Diffusers, ComfyUI, Nunchaku, SageAttention, mmh3 or stable-audio-tools was found in the inspected account repository results. Recheck account repositories before any future acquisition.

## Provider inventory

| Project | Role | License | Modalities | Backends / features | HeavenzFire status |
|---|---|---|---|---|---|
| SGLang Diffusion — https://github.com/sgl-project/sglang | Serving runtime | Apache-2.0 | image, video, audio, 3D, action (pipeline-dependent) | CUDA, ROCm, Intel XPU, Ascend, Apple Silicon, Moore Threads; dynamic batching, JIT kernels, caching, distributed serving | Local OpenAI-compatible image and video-job adapters implemented; no upstream fork or live server verified |
| stable-diffusion.cpp — https://github.com/leejet/stable-diffusion.cpp | Native runtime | MIT | image, image edit, video, upscale | CUDA, Vulkan, Metal, SYCL, OpenCL, CPU; ggml/GGUF, quantization, low-VRAM, native async API | Local OpenAI-compatible image adapter implemented; no upstream fork or live server verified |
| FastVideo — https://github.com/hao-ai-lab/FastVideo | Video runtime / serving stack | Apache-2.0 | video, audio-video | CUDA and Apple Silicon MLX; quantization, distillation, sequence parallelism, multi-node; OpenAI video-job API | Local create/retrieve/download video-job adapter implemented; no upstream fork or live server verified |
| LightX2V — https://github.com/ModelTC/LightX2V | Image/video inference and task-serving runtime | Apache-2.0 | image, video, audio-video | CUDA; INT8/FP8/Triton, CPU offload, NUMA-aware offload, distributed workers, task queue | Local image/video task submission, status and result adapter implemented; no upstream fork or live server verified |
| Diffusers — https://github.com/huggingface/diffusers | Model library / pipeline layer | Apache-2.0 | image, video, audio | PyTorch device backends; schedulers, offload, compilation and quantization integrations | Catalog only; candidate compatibility layer |
| ComfyUI — https://github.com/Comfy-Org/ComfyUI | Workflow runtime | GPL-3.0 | image, video, audio, 3D | CUDA, ROCm, Intel, Apple Silicon, CPU; graph execution and memory management | Local workflow submission, history and output HTTP adapter implemented; no ComfyUI source code copied |
| mmh3 — https://github.com/mmh3-org/mmh3 | Native specialist runtime | MIT | MiniMax H3 image/video/audio-video | CUDA and Metal; Rust, quantization and distributed workers | Catalog only; early-stage and model-specific |
| stable-audio-tools — https://github.com/Stability-AI/stable-audio-tools | Audio model library | UNVERIFIED | audio | PyTorch; model-specific GPU/CPU execution | Disabled pending exact source and weight license review |
| Nunchaku — https://github.com/nunchaku-ai/nunchaku | Optimization library | Apache-2.0 | image | CUDA; SVDQuant and 4-bit inference | Catalog only; not a standalone runtime |
| SageAttention — https://github.com/thu-ml/SageAttention | Kernel library | Apache-2.0 | image, video | CUDA; quantized attention and fused kernels | Catalog only; not a standalone runtime |

## Implemented in this branch

File: `capability_independence/diffusion_mesh.py`

1. A typed provider catalog separates serving runtimes, native runtimes, model libraries, workflow runtimes and optimization/kernel libraries.
2. **SGLang Diffusion + stable-diffusion.cpp:** local OpenAI-compatible image generation through `/v1/images/generations`; output is accepted only as `b64_json`.
3. **SGLang Diffusion + FastVideo:** local OpenAI-compatible video-job submission, status retrieval and MP4 content retrieval through `/v1/videos`.
4. **LightX2V:** local image/video task submission, task status and result retrieval through its `/v1/tasks/{image|video}` API.
5. **ComfyUI:** local workflow submission, history lookup and output retrieval through `/prompt`, `/history/{prompt_id}` and `/view`. Caller supplies the workflow graph; no ComfyUI source code is copied.
6. The original local adapters remain loopback-only. A separate online SGLang adapter requires HTTPS on port 443, an exact hostname allowlist, and a runtime bearer token; wildcard hosts, URL credentials, query strings, fragments and redirects are rejected. It sends no token to a non-allowlisted host.
7. Remote image and video calls use the SGLang OpenAI-compatible API. Image responses are accepted only as base64 payloads; video jobs use create/retrieve/content routes. Job clients expose explicit calls and do not create hidden polling loops.
8. Remote egress is opt-in through three runtime environment settings. There is no automatic hosted fallback, model-weight acquisition, dependency installation or telemetry.

Tests: `tests/test_diffusion_mesh.py` (12 tests) and `tests/test_diffusion_online.py` (10 tests) cover local provider contracts, remote HTTPS allowlisting, authentication headers, redirects, token redaction, image/video lifecycle and malformed responses. The previous CI run exposed 3 test-harness errors caused by reading `urllib.request.Request.method`; those assertions were corrected to use `get_method()`. The new revision must still pass CI before validation is complete.

## Not yet implemented / not claimed

- No upstream repositories have been forked or mirrored in this slice.
- No diffusion engine dependency has been installed.
- No live SGLang, stable-diffusion.cpp, FastVideo, LightX2V or ComfyUI server has been started or queried. The remote client is contract-tested only; no online endpoint or runtime credential was supplied.
- No real image, video or audio output has been generated by these adapters.
- No audio-only generation adapter has been implemented; audio-video output depends on the selected model and video/task provider.
- No ROCm, Metal, CUDA, MLX or CPU parity has been independently tested.
- No model checkpoint has been downloaded or licensed for use.
- No benchmark, quality comparison, VRAM measurement or end-to-end performance result exists.
- Diffusers, mmh3, stable-audio-tools, Nunchaku and SageAttention remain catalog-only; stable-audio-tools remains disabled pending license review.

## Online deployment configuration

The Python package exports `RemoteSGLangDiffusionProvider` and `remote_provider_from_environment`. Set all three variables in the online service's protected runtime environment (not in Git):

- `HF_DIFFUSION_REMOTE_BASE_URL=https://your-inference-host.example/v1`
- `HF_DIFFUSION_REMOTE_ALLOWED_HOSTS=your-inference-host.example` (comma-separated exact hostnames; no wildcards)
- `HF_DIFFUSION_REMOTE_API_KEY` (injected from a secret manager; never committed)

Example:

```python
from capability_independence import remote_provider_from_environment

provider = remote_provider_from_environment()
health = provider.health()
# Explicit calls: provider.generate_image(...) or provider.create_video(...)
```

The online endpoint must expose the documented SGLang Diffusion API. The caller is responsible for deploying it behind TLS and a trusted access-control boundary. The client rejects redirects, bounds response bodies (default 256 MiB), and does not perform DNS suffix matching, retries, fallback, or background polling. The environment example intentionally leaves all remote settings blank.

Run a real endpoint check from the online service host after supplying its protected environment:
```sh
python scripts/diffusion-online-smoke.py
python scripts/diffusion-online-smoke.py --generate --model YOUR_SERVED_MODEL --prompt "A red fox in a snowy forest"
```
The first command verifies authenticated reachability and model discovery. The second generates one image, validates its PNG/JPEG signature, writes it locally, and prints its SHA-256. Neither command is run automatically by CI or against an unknown endpoint. A successful contract test does not establish that the user's deployed service is reachable.

Run a real endpoint check from the online service host after supplying its protected environment:
```sh
python scripts/diffusion-online-smoke.py
python scripts/diffusion-online-smoke.py --generate --model YOUR_SERVED_MODEL --prompt "A red fox in a snowy forest"
```
The first command verifies authenticated reachability and model discovery. The second generates one image, validates its PNG/JPEG signature, writes it locally, and prints its SHA-256. Neither command is run automatically by CI or against an unknown endpoint. A successful contract test does not establish that the user's deployed service is reachable.

## Fork / integration decision

Recommended acquisition order:
1. SGLang upstream fork: serving API, scheduling, multimodal engine and broad backend ambition.
2. stable-diffusion.cpp upstream fork: portable native execution, GGUF/quantization and low-VRAM use.
3. FastVideo upstream fork: video-specialist execution and serving.
4. LightX2V: selectively adopt optimization implementations rather than duplicate a second general engine.
5. Diffusers: use as compatibility/reference dependency where necessary, not as another full fork by default.
6. Nunchaku and SageAttention: integrate as optional CUDA optimization plugins after compatibility tests.
7. ComfyUI and mmh3: maintain as isolated workflow/native-provider candidates; do not combine their code into the core before license and architecture review.
8. stable-audio-tools: do not adopt until exact license and checkpoint terms are verified.

No upstream fork objects were created in this slice. The available GitHub operations allowed branch/file commits but did not expose an upstream-fork operation. Fork creation is distinct from adding an adapter. Do not label an adapter, registry entry, git submodule, or downloaded archive as an upstream fork. Any fork operation must preserve upstream attribution, license and NOTICE files, and record the exact upstream commit and fork HEAD.

## Primary upstream API evidence

- SGLang Diffusion overview: https://docs.sglang.io/docs/sglang-diffusion/index
- SGLang OpenAI-compatible media API: https://docs.sglang.io/docs/sglang-diffusion/api/openai_api
- stable-diffusion.cpp server API: https://github.com/leejet/stable-diffusion.cpp/blob/master/examples/server/api.md
- FastVideo OpenAI video-job API and CUDA/MLX serving: https://github.com/hao-ai-lab/FastVideo/blob/main/docs/cookbook/openai-api.md
- LightX2V task server API and task lifecycle: https://github.com/ModelTC/LightX2V/blob/main/lightx2v/server/README.md
- ComfyUI workflow HTTP/WebSocket routes: https://github.com/Comfy-Org/docs/blob/main/development/comfyui-server/comms_routes.mdx

## Branch evidence

Implementation branch: `feat/diffusion-engine-mesh-20270102`

Base commit: `d468e8c28c130a25c2513bd3fd9d0e40fd365871`

This work is isolated from `docs/knowledge-fabric-adoption-20270102`; that branch was observed 39 commits ahead of `ff7cdd95ef60211c5ad1aea4747a6aa9aa4fc72a` and was not modified here.
