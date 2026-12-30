# E2E performance benchmark protocol

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Purpose

Compare the existing 20-step SD 1.5 baseline with the opt-in LCM-SD15 lane at 6 steps on Zach's TUF. This is a measurement protocol, not a claim that LCM is faster or visually equivalent.

## Known starting measurements (Zach-reported)

- Ollama `qwen2.5:0.5b` chat/reasoning: **6.37 seconds**.
- Free system RAM under the reported load: approximately **1.6 GB**.
- Minimum target before starting image generation: **at least 3 GB free RAM**.
- Hardware: NVIDIA GTX 1650 with 4 GB VRAM; system RAM: 8 GB.
- `LCM-SD15.safetensors` LoRA: 134 MB, reported already installed in ComfyUI `models/loras/`.

These values are user-supplied baselines and have not been independently remeasured in this repository session. Do not treat the 3 GB target as proof that a run will fit.

## Controlled comparison

Run the two configurations on the same machine, after a reboot or equivalent clean baseline, with the same ComfyUI version, checkpoint, exact positive and negative prompts, dimensions, seed, batch size, and output settings.

| Setting | Baseline | LCM lane |
|---|---:|---:|
| Checkpoint | same SD 1.5 checkpoint | same SD 1.5 checkpoint |
| LoRA | none | `LCM-SD15.safetensors` |
| Steps | 20 | 6 |
| CFG | 7.0 | 1.5 |
| Dimensions | 512 × 768 | 512 × 768 |
| Seed | identical recorded seed | identical recorded seed |

Use a fixed seed and preserve the exact prompt text for both runs. The runner records `reason_ms`, `image_ms`, `forge_ms`, and `total_ms` in `runs/<run-id>/result.json`. For the comparison, record ComfyUI generation time separately from full pipeline time; `image_ms` includes image backend work and local image validation/write.

## Capture sheet

For each run, preserve:

- UTC timestamp, run ID, branch and full commit SHA.
- Configuration: checkpoint filename and file hash, LoRA filename and file hash (LCM only), steps, CFG, dimensions, seed, sampler, scheduler, prompt and negative prompt.
- `reason_ms`, `image_ms`, `forge_ms`, `total_ms` from result.json.
- Wall-clock ComfyUI queue-to-image time in seconds.
- Image bytes, image SHA-256, output path, and Forge inbox SHA-256.
- Free system RAM immediately before generation and minimum observed free RAM during generation; report units and collection method.
- Peak VRAM if available, plus GPU utilization and any OOM, stall, retry, or fallback.
- Zach's image-quality call for each image (usable / not usable, defects, likeness/composition notes). Keep the original images for a blinded side-by-side review if practical.

Repeat each configuration at least three times after the first warm-up run; report every sample and median, not just the best result. Do not mix warm and cold starts without labeling them.

**Execution-cache control (required):** The installed ComfyUI version must run with execution caching disabled for every measured sample. For versions whose CLI exposes `--cache-none`, start the ComfyUI `main.py` process with that argument; verify it is supported with `python main.py --help` before the benchmark. Record the exact ComfyUI version and launch arguments in the capture sheet, and retain the console log showing the KSampler node executed for every sample. If the installed version does not support `--cache-none`, do not report a generation-time median until its documented cache-reset mechanism has been verified and applied before every sample. Do not silently treat a cache replay as a generation.

## Decision rule

No speedup claim until the TUF measurements exist. A usable LCM result requires both measured time and Zach's explicit quality call. If LCM is faster but quality is unacceptable, report that plainly. If free RAM is below 3 GB before generation, defer the run rather than treating memory pressure as a benchmark result. Never infer speedup from step count alone.

## Commands

Run both command blocks from the repository root.

Baseline:

```powershell
$env:COMFY_LCM = "0"
$env:COMFY_WIDTH = "512"
$env:COMFY_HEIGHT = "768"
$env:COMFY_STEPS = "20"
$env:COMFY_CFG = "7"
# Set the same checkpoint, prompt, and positive seed recorded for the LCM run.
$env:COMFY_PROMPT_OVERRIDE = "Paste the exact prompt from the first run here."
$env:COMFY_SEED = "5936109"
py -3 UnifiedField\E2EDemo\runner.py run
```

LCM:

```powershell
$env:COMFY_LCM = "1"
$env:COMFY_WIDTH = "512"
$env:COMFY_HEIGHT = "768"
$env:COMFY_LCM_LORA = "LCM-SD15.safetensors"
$env:COMFY_STEPS = "6"
$env:COMFY_CFG = "1.5"
# Keep checkpoint, prompt, dimensions, and seed identical to baseline.
$env:COMFY_PROMPT_OVERRIDE = "Paste the exact prompt from the first run here."
$env:COMFY_SEED = "5936109"
py -3 UnifiedField\E2EDemo\runner.py run
```

