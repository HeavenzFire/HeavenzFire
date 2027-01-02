# HeavenzFire OASIS AI Video Generation Suite

The video suite adds a real, pluggable MP4 generation path alongside the existing OASIS native media code. For online-first use, it includes an explicit Hugging Face ZeroGPU adapter backed by the live Lightricks LTX Video 0.9.8 Distilled Space for both text-to-video and image-to-video. It does **not** replace `native_media.py` or the synthetic-trained 16×16 DDPM experiment. Those older tools remain procedural/synthetic and export GIF/PNG assets; this suite uses an actual installed video model or an explicitly configured remote inference service.

## Honest capability boundary

- **Text-to-video:** local Diffusers Wan 2.1 T2V 1.3B and CogVideoX 2B adapters.
- **Image-to-video:** local Diffusers CogVideoX 5B I2V and Wan 2.1 I2V 14B adapters.
- **Output:** verified MP4, poster PNG, metadata JSON, and SHA-256 receipt JSON.
- **Jobs:** durable SQLite queue with idempotency, queued/running/succeeded/failed/cancelled states, progress updates, retry, and cancellation of queued jobs.
- **Local-first:** local model paths only. The suite does not download weights, contact a model hub, or silently fall back to procedural output.
- **Hosted online:** `hf-ltx-video-zero` calls the public `Lightricks/ltx-video-distilled` Space through its Gradio API. It supports both tasks, uses the Space's default large ZeroGPU allocation (48 GB), and is disabled by default. Selecting it explicitly and enabling `HEAVENZFIRE_VIDEO_ALLOW_HOSTED=1` sends the prompt and optional image to that Space. The adapter uses anonymous access only; it does not read `HF_TOKEN`, paid inference-provider credentials, or billing credentials.
- **Cloud:** the separate generic synchronous HTTPS adapter remains disabled by default and requires explicit opt-in plus explicit engine selection. No cloud provider is selected by `auto` routing.

An available engine is not the same thing as a downloaded model. Hardware checks are capability gates, not a guarantee of quality or speed. The detector reports missing packages, model paths, codecs, CUDA, RAM, and VRAM. Inference fails the job with a concrete blocker when requirements are not met.

## Requirements

- Python 3.10 or later (Python 3.11/3.12 recommended).
- FFmpeg and FFprobe available on `PATH`, or configured with `FFMPEG_PATH` and `FFPROBE_PATH`.
- For local Diffusers engines: a compatible PyTorch CUDA build, `diffusers`, `transformers`, `accelerate`, and Pillow. For the hosted ZeroGPU engine: `httpx[http2]>=0.27` and internet access; local CUDA, local model weights, and a hosted API token are not required.
- The model weights must already exist at a local directory path. No model files or credentials belong in Git.

### Install runtime dependencies (PowerShell)

Choose the PyTorch wheel that matches the installed NVIDIA driver/CUDA platform from the official PyTorch install selector; do not blindly copy a CUDA wheel for a different driver. Then install the Diffusers runtime:

```powershell
py -3.12 -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
python -m pip install --upgrade pip
# Install the correct PyTorch build using https://pytorch.org/get-started/locally/
python -m pip install torch torchvision
python -m pip install "diffusers>=0.35" "transformers>=4.44" "accelerate>=0.34" "Pillow>=10"
```

Install FFmpeg/FFprobe separately using the package source you trust, then verify:

```powershell
ffmpeg -version
ffprobe -version
```

On systems that expose only `ffmpeg.exe` or a nonstandard path, set `FFMPEG_PATH` and `FFPROBE_PATH` to the exact executable paths.

### Install model weights manually

Model downloads are intentionally an operator action. For example, after installing the Hugging Face CLI and reviewing each model card/license:

```powershell
python -m pip install -U huggingface_hub
hf download Wan-AI/Wan2.1-T2V-1.3B-Diffusers --local-dir .\\models\\video\\wan21-t2v-1.3b
hf download THUDM/CogVideoX-2b --local-dir .\\models\\video\\cogvideox-2b-t2v
hf download THUDM/CogVideoX-5b-I2V --local-dir .\\models\\video\\cogvideox-5b-i2v
hf download Wan-AI/Wan2.1-I2V-14B-480P-Diffusers --local-dir .\\models\\video\\wan21-i2v-14b
```

Only set an engine's environment variable after the download has completed and the directory contains the complete Diffusers model. The application loads from that directory with `local_files_only=True` and never fetches missing files.

## Hardware-aware engine notes

| Engine | Task | Gate in this suite | Notes |
|---|---|---|---|
| `cogvideox-2b-t2v` | Text-to-video | 3,500 MiB free VRAM, 16 GiB system RAM, CUDA capability 7.5+ | Sequential CPU offload; low-memory mode is expected to be slow. |
| `wan21-t2v-1.3b` | Text-to-video | 8,192 MiB total VRAM, 16 GiB system RAM, CUDA capability 7.0+ | Wan's published 1.3B Diffusers setup is around 8.19 GiB; not a 4 GB GPU target. |
| `cogvideox-5b-i2v` | Image-to-video | 19,456 MiB total VRAM, 48 GiB system RAM, CUDA capability 8.0+ | Larger I2V model; not a small-GPU route. |
| `wan21-i2v-14b` | Image-to-video | 35,840 MiB total VRAM, 64 GiB system RAM, CUDA capability 8.0+ | Large model; requires a high-memory GPU workstation. |

The CogVideoX 2B Diffusers documentation describes sequential CPU offload as a way to reduce VRAM below 4 GB, with a significant speed cost. This suite still requires at least 3.5 GiB *free* VRAM and 16 GiB system RAM before selecting that route. A GTX 1650 4 GB is therefore only a possible CogVideoX 2B experiment if its live free VRAM, CUDA capability, RAM, dependencies, model weights, and FFmpeg all pass detection; it is not a supported Wan 1.3B target. The detector is authoritative for the actual machine, not this planning table.

References: [Wan 2.1 Diffusers documentation](https://huggingface.co/docs/diffusers/main/en/api/pipelines/wan), [Wan 2.1 T2V 1.3B model card](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers), [CogVideoX Diffusers documentation](https://huggingface.co/docs/diffusers/main/en/api/pipelines/cogvideox), [CogVideoX 2B model card](https://huggingface.co/THUDM/CogVideoX-2b).

## Configuration

Copy the new keys from the repository `.env.example` into your local environment or load them through your existing environment-file loader. The suite reads process environment variables; it does not implicitly read `.env` files.

| Variable | Default | Purpose |
|---|---|---|
| `HEAVENZFIRE_VIDEO_OUTPUT_DIR` | `./data/videos` | MP4/poster/metadata/receipt output root. |
| `HEAVENZFIRE_VIDEO_STATE_DIR` | `./data/video-state` | Local SQLite job database. |
| `HEAVENZFIRE_VIDEO_MODEL_WAN21_T2V_1_3B` | unset | Existing Wan 2.1 1.3B T2V model directory. |
| `HEAVENZFIRE_VIDEO_MODEL_COGVIDEOX_2B_T2V` | unset | Existing CogVideoX 2B T2V model directory. |
| `HEAVENZFIRE_VIDEO_MODEL_COGVIDEOX_5B_I2V` | unset | Existing CogVideoX 5B I2V model directory. |
| `HEAVENZFIRE_VIDEO_MODEL_WAN21_I2V_14B` | unset | Existing Wan 2.1 14B I2V model directory. |
| `FFMPEG_PATH`, `FFPROBE_PATH` | discovered on `PATH` | Explicit codec executable overrides. |
| `HEAVENZFIRE_VIDEO_ALLOW_CLOUD` | `0` | Must be `1` to permit the optional remote engine. |
| `HEAVENZFIRE_VIDEO_ALLOW_HOSTED` | `0` | Must be `1` before the explicit `hf-ltx-video-zero` engine can send prompts/images to the public Space. |
| `HEAVENZFIRE_VIDEO_HOSTED_SPACE` | `Lightricks/ltx-video-distilled` | Hugging Face Space owner/name; defaults to the verified LTX Video 0.9.8 Distilled Space. |
| `HEAVENZFIRE_VIDEO_CLOUD_ENDPOINT` | unset | HTTPS endpoint accepting the documented synchronous request contract. |
| `HEAVENZFIRE_VIDEO_CLOUD_TOKEN` | unset | Optional bearer token; never committed or written to the job database/receipts. |
| `HEAVENZFIRE_VIDEO_REQUEST_TIMEOUT` | `900` | Remote request timeout, 1–1,800 seconds. |
| `HEAVENZFIRE_VIDEO_MAX_OUTPUT_MIB` | `1024` | Maximum MP4 output size, 1–4,096 MiB. |
| `HEAVENZFIRE_VIDEO_STORE_PROMPTS` | `0` | Include original prompt in metadata; the local job DB still stores the prompt for retries. |

Online-first launch (no local GPU or model weights required):

```powershell
python -m pip install "httpx[http2]>=0.27"
$env:HEAVENZFIRE_VIDEO_ALLOW_HOSTED = "1"
$env:HEAVENZFIRE_VIDEO_HOSTED_SPACE = "Lightricks/ltx-video-distilled"
python -m src.oasis.video_suite_cli detect --task text-to-video
```

The hosted engine is still selected explicitly for every generation; `auto` remains local-only and never sends data online. LTX's Space fixes output at 30 fps and derives its frame count from duration in `N*8+1` frame blocks; the common request's `--fps` converts frames to a duration, and `--steps` is recorded but not applied because the Space uses its distilled schedule. One short preview clip is the safe anonymous test profile:

```powershell
python -m src.oasis.video_suite_cli generate --task text-to-video --prompt "A red paper kite glides slowly above a green field on a clear spring day, gentle cinematic camera movement" --engine hf-ltx-video-zero --preset preview --seed 42
```

Image-to-video uses the same online model and a local starting image:

```powershell
python -m src.oasis.video_suite_cli generate --task image-to-video --image .\\assets\\starting-frame.png --prompt "The camera slowly moves forward as the trees sway in a light breeze" --engine hf-ltx-video-zero --preset preview --seed 42
```

**Quota boundary:** the current Space source declares a maximum GPU-runtime budget of 60 seconds for clips up to seven seconds and 75 seconds above that. It does not specify a GPU size, so it uses Hugging Face's documented default `large` profile (48 GB, 1× quota), not `xlarge`. Anonymous accounts receive 120 seconds/day; a short run can consume up to 60 seconds of that allowance depending on actual runtime. The adapter blocks requests above seven seconds to keep the configured budget inside the anonymous daily allowance, does not attach any token, and does not retry a failed queue session (to avoid duplicate GPU use). Availability and remaining quota are controlled by Hugging Face and may still cause a clear job failure. The Space operator's retention policy is not verified; prompts and optional images leave the local machine. Review [Hugging Face ZeroGPU quotas](https://huggingface.co/docs/hub/en/spaces-zerogpu) and the [LTX Space source](https://huggingface.co/spaces/Lightricks/ltx-video-distilled).

Cloud must be enabled and selected explicitly with `--engine cloud-http`. Auto routing never chooses cloud. The cloud adapter sends one synchronous POST with JSON fields `task`, `prompt`, `seed`, `fps`, `frames`, `width`, `height`, `steps`, `guidance`, `preset`, and optional base64 `image_base64`; it expects the response body to be a `video/mp4` stream. Redirects and asynchronous job URLs are rejected. Remote processing, retention, network egress, and provider billing are outside the local zero-telemetry guarantee; review the endpoint's contract before opting in. No cloud request is made by configuration detection or tests.

## Launch and use

Run commands from the repository root. Set environment variables first, then inspect the current capability report:

```powershell
python -m src.oasis.video_suite_cli detect --task text-to-video
python -m src.oasis.video_suite_cli engines --task text-to-video
python -m src.oasis.video_suite_cli presets
```

Text-to-video, automatic local routing:

```powershell
python -m src.oasis.video_suite_cli generate --task text-to-video --prompt "A slow aerial shot over a misty forest at sunrise" --engine auto --preset preview --seed 42
```

Image-to-video (source image must be a local PNG, JPEG, or WebP file):

```powershell
python -m src.oasis.video_suite_cli generate --task image-to-video --image .\\assets\\starting-frame.png --prompt "The camera slowly pushes forward as leaves move in the wind" --engine auto --preset preview --seed 42
```

Use `--engine hf-ltx-video-zero` for the explicit hosted-first path, or `--engine cogvideox-2b-t2v` / another exact model ID for a specific local backend. `auto` selects only a qualified local engine; if none qualifies, the command exits nonzero with the engine blockers. It does not generate a placeholder, switch to the procedural renderer, or use the cloud adapter.

For queue-oriented operation, submit and run in separate steps:

```powershell
python -m src.oasis.video_suite_cli submit --task text-to-video --prompt "A quiet ocean coastline at blue hour" --engine auto --preset preview --idempotency-key coast-blue-hour-001
python -m src.oasis.video_suite_cli list
python -m src.oasis.video_suite_cli run <job-id>
python -m src.oasis.video_suite_cli status <job-id>
```

The queue is deliberately operator-driven: `submit` persists a job but does not start a background worker. `run-next` runs one queued job; it is not a daemon or a simulated worker. Inspect progress with `status` while a job is running. A process crash marks an interrupted running job failed during the next queue initialization; retry it explicitly:

```powershell
python -m src.oasis.video_suite_cli retry <job-id>
python -m src.oasis.video_suite_cli run <job-id>
python -m src.oasis.video_suite_cli cancel <job-id>
```

`cancel` only cancels a queued job. A running model call is not falsely reported as canceled.

## Python API / plug-in engines

```python
from src.oasis.video_suite import VideoSuite, VideoRequest

suite = VideoSuite()
request = VideoRequest.from_mapping({
    "task": "text-to-video",
    "prompt": "A red kite crossing a wide winter sky",
    "engine": "auto",
    "preset": "preview",
    "seed": 7,
})
job = suite.submit(request, idempotency_key="kite-winter-007")
job = suite.run(job["job_id"])
print(suite.status(job["job_id"]))
```

A custom engine implements `engine_id`, supported `tasks`, `probe(task, hardware)` and `generate(request, output_path, progress)`. Register it through `VideoSuite(config, plugins=[...])` or `suite.register_engine(engine)`. To participate in automatic local routing, its probe result must explicitly declare `kind: "local-plugin"` and `available: true`; cloud plugins should not identify as local. Its `generate` method must return a real MP4 path. The output manager independently validates the MP4 container and video stream with FFprobe before recording success.

## Outputs and evidence

Each successful job creates a unique directory below `HEAVENZFIRE_VIDEO_OUTPUT_DIR`. Each attempt is isolated under `<job-id>/attempt-NNN` so a retry preserves the earlier attempt's failure record without clobbering it:

- `video.mp4` — the generated video stream.
- `poster.png` — extracted poster frame.
- `metadata.json` — task, engine/model, generation parameters, dimensions, duration, hashes, and prompt hash. The raw prompt is omitted unless prompt storage is explicitly enabled.
- `receipt.json` — schema version, job ID, engine ID, and SHA-256 + byte count for the MP4, poster, and metadata file.

The SQLite database below `HEAVENZFIRE_VIDEO_STATE_DIR` holds job state, progress, idempotency, configuration snapshot, prompt, and errors needed for execution/retry. Keep these directories local and protected. They are not intended as committed project artifacts.

## Tests and verification

```powershell
python -m unittest -v tests/test_oasis_video_suite.py
python -m py_compile src/oasis/video_suite.py src/oasis/video_suite_cli.py
python -m src.oasis.video_suite_cli --help
```

Tests cover configuration, request validation, task-aware hardware routing, hosted opt-in, Gradio request construction and one-client session pinning with mocked HTTP responses, cloud opt-in/token redaction, plugin routing, idempotency, job lifecycle/retry/cancellation, MP4/FFprobe validation, poster generation, metadata and receipt hashes, and fail-closed behavior when no engine is available. A test-only engine uses FFmpeg to produce a tiny valid test clip; it is not registered in production routing and cannot be selected by `auto`.

The hosted route requires `httpx[http2]`, a reachable public Space, remaining ZeroGPU quota, and local FFmpeg/FFprobe for receipt and poster creation; it does not require local weights or CUDA. CI tests mock the Gradio API and do not consume hosted GPU quota. No actual hosted generation is claimed until a real job succeeds and its MP4 receipt is verified. Local Diffusers inference still requires the configured local weights and hardware gates.
