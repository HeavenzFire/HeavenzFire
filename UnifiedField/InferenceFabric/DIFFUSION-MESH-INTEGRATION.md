# Diffusion Mesh Integration

## Repositories and branches

- Engine repository: https://github.com/HeavenzFire/HeavenzFire-Swarm-Engine
- Engine branch: feat/diffusion-mesh-20270102
- HeavenzFire integration repository: https://github.com/HeavenzFire/HeavenzFire
- Integration branch: feat/diffusion-provider-inferencefabric-20270102

## Architecture

The dedicated engine owns local model loading, provider selection, command construction, and execution. The main HeavenzFire InferenceFabric owns the local API-facing provider adapter. Communication is loopback-only at 127.0.0.1:11830. The adapter rejects remote endpoints even when strict-local mode is not separately enabled.

The engine exposes GET /health, GET /v1/models, POST /v1/images/generations, and POST /v1/videos/generations. The fabric exposes GET /api/diffusion/models and forwards the image/video generation routes. The 11800 compatibility gateway also forwards those routes to the 11820 fabric, and explicitly revalidates the upstream as loopback before forwarding. The existing chat-completions path remains separate; diffusion providers are not advertised as text-chat engines.

## Start the engine service

From the dedicated engine repository root:

    set HEAVENZFIRE_DIFFUSION_MODEL_DIR=models
    set HEAVENZFIRE_DIFFUSION_OUTPUT_DIR=outputs
    python -m diffusion_mesh.server

The service binds to 127.0.0.1:11830 only. Install the selected native engine binaries separately and place model files beneath the configured model directory. No automatic model download is implemented.

## Request contract

POST /v1/images/generations or POST /v1/videos/generations accepts JSON with prompt, model_path (relative to the configured model root), optional engine, components, width, height, steps, output (relative to output root), and timeout_seconds. Video additionally accepts video_frames and fps. The server confines model and output paths to their configured roots and refuses existing output files.

Omitting execute or setting execute=false returns a command plan. Only execute=true starts the native executable. The provider adapter forwards that flag unchanged as a strict boolean.

## Verification boundary

- Adapter source and contract tests are committed on their respective feature branches.
- No native diffusion binary has been installed or invoked by this integration.
- No model weights have been downloaded.
- No image/video generation has been claimed.
- The current local workstation MCP reported PeerLink unreachable and insufficient memory headroom (120,537,088 bytes available; zero worker capacity). Heavy local builds/inference are therefore blocked at this measurement.
- GitHub Actions runs for the new branch workflows have not yet been observed; no CI pass is claimed.
- Common offline environment variables are not a firewall. Zero egress remains unverified without OS-level enforcement and independent traffic measurement.
- Upstream repositories are referenced, not yet forked or vendored. Fork creation is not exposed by the connected GitHub repository actions; no fake fork/submodule claim is made.

## Next engineering gates

1. Fork/pin upstream source at exact commit SHAs, retain licenses, audit transitive dependencies, and establish update policy.
2. Build stable-diffusion.cpp for CPU and Vulkan first; then CUDA/Metal/SYCL/OpenCL as hardware permits.
3. Build gguf-org/diffusion independently and compare output/format compatibility; do not assume it is independent of stable-diffusion.cpp lineage.
4. Bind diffusion-rs only if a Rust library API offers a measurable advantage over the C API; it is a binding, not a second engine.
5. Add MNN, ONNX Runtime/ADI, OpenVINO, TensorRT and MLX only behind separate capability-tested adapters.
6. Run a tiny local model fixture, then a real model smoke test with output hashes, runtime, peak RSS/VRAM, backend, model SHA, and zero-egress evidence.
