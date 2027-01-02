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

1. A typed provider catalog keeps engine roles separate from optimization libraries.
2. Only two providers are marked as having an implemented API adapter: SGLang Diffusion and stable-diffusion.cpp.
3. Both use the documented OpenAI-compatible `/v1/images/generations` request shape.
4. The adapter permits only HTTP loopback endpoints (`localhost`, `127.0.0.0/8`, `::1`). It rejects LAN/public hosts, HTTPS endpoints, embedded credentials, query strings and fragments.
5. Image output is accepted only as `b64_json`; the client does not fetch remote output URLs.
6. Requests have explicit prompt, model, size, count and quality; count is bounded to 1–4.
7. There is no hosted fallback, automatic download, model-weight acquisition, dependency installation or telemetry.

Tests: `tests/test_diffusion_mesh.py`. They cover catalog role separation, loopback policy, API path and payload, base64 output validation, health response and transport failure.

## Not yet implemented / not claimed

- No upstream repositories have been forked or mirrored in this slice.
- No diffusion engine dependency has been installed.
- No live SGLang or stable-diffusion.cpp server has been started or queried.
- No real image has been generated by either adapter.
- No audio-only generation adapter has been implemented; audio-video generation is exposed only through model-dependent video/task providers.
- No ROCm, Metal, CUDA or CPU parity has been independently tested.
- No model checkpoint has been downloaded or licensed for use.
- No benchmark, quality comparison, VRAM measurement or end-to-end performance result exists.
- FastVideo, LightX2V, Diffusers, ComfyUI, mmh3, stable-audio-tools, Nunchaku and SageAttention are cataloged only.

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
