# HeavenzFire end-to-end demo runner

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.

A local, stdlib-only Python runner. No telemetry. Ollama and ComfyUI are contacted only on loopback. An optional remote image lane is disabled unless all three HF_ONLINE_IMAGE_* variables are configured; its output is labeled ONLINE.

## Pipeline

1. Fixed Human Forge portrait request.
2. Local Ollama at http://127.0.0.1:11434/api/generate expands it into one prompt. OLLAMA_MODEL defaults to qwen2.5:3b. Reason failure is ABSTAIN; no fake prompt.
3. Local ComfyUI at http://127.0.0.1:8188 is tried first: checkpoint-based txt2img, poll /history, download /view.
4. If local image generation fails, explicitly configured HF_ONLINE_IMAGE_URL, HF_ONLINE_IMAGE_KEY, HF_ONLINE_IMAGE_MODEL may be tried. It is always labeled ONLINE.
5. PNG/JPEG magic and >10,000-byte validation rejects placeholders.
6. Image and manifest.json are copied to forge_inbox/<run-id>/; manifest includes SHA-256, prompt, glb_produced:false.
7. Portrait, result.json, and previous-hash-linked ledger.jsonl are saved under runs/<run-id>/.

**Forge boundary:** forge_inbox is the defined file handoff/import inbox. The runner verifies staging and hashes; it does not claim the Human Forge UI opened, parsed, or converted the asset. No GLB is claimed unless Human Forge actually emits one.

## Windows 11 setup on Zach's TUF

### 1. Python and Ollama

In PowerShell:
- Install Ollama for Windows from https://ollama.com/download.
- Run: py -3 --version
- Run: ollama pull qwen2.5:3b
- Run: ollama list
- Keep Ollama running. Confirm http://127.0.0.1:11434/api/tags responds locally.

### 2. NVIDIA driver and ComfyUI

1. Install/update the NVIDIA driver for the TUF from the official ASUS/NVIDIA support channel. Reboot.
2. Run nvidia-smi in PowerShell. If unavailable or no supported GPU appears, resolve the driver/GPU issue first.
3. Download the official ComfyUI Windows Portable NVIDIA package from https://github.com/comfyanonymous/ComfyUI/releases.
4. Extract, for example, to C:\AI\ComfyUI_windows_portable.
5. Download a compatible checkpoint with freely available weights and place its .safetensors file in ComfyUI\models\checkpoints\.
6. Start run_nvidia_gpu.bat. Wait for the console to report the local server on port 8188.
7. Confirm http://127.0.0.1:8188/system_stats responds.

**CUDA note:** the portable NVIDIA package supplies a bundled Python/PyTorch CUDA environment; the NVIDIA driver is still required. CUDA/model compatibility and performance on Zach's exact TUF GPU remain unverified until checked on that machine. Begin with a modest checkpoint and the 768x1024 workflow; do not assume a model fits VRAM.

### 3. Checkpoint and license

Use only weights that are free to download and whose license permits the intended use. Examples to evaluate:
- Stable Diffusion 1.5 (runwayml/stable-diffusion-v1-5), CreativeML Open RAIL-M.
- SDXL Base 1.0 (stabilityai/stable-diffusion-xl-base-1.0), CreativeML Open RAIL++-M.

These are open-weight, license-restricted models, not unrestricted public-domain assets. Read the model card and full license before use; comply with restrictions and attribution/redistribution terms. Do not use checkpoints of unknown provenance. SDXL may require more VRAM; Zach's GPU capacity is not yet verified.

Set the exact checkpoint filename in PowerShell:
    $env:COMFY_CHECKPOINT = "your-checkpoint-filename.safetensors"

### 4. Run

From the repository root in PowerShell:
    $env:OLLAMA_MODEL = "qwen2.5:3b"
    $env:COMFY_CHECKPOINT = "your-checkpoint-filename.safetensors"
    py -3 UnifiedField\E2EDemo\runner.py probe
    py -3 UnifiedField\E2EDemo\runner.py run --root .

Copy run_id from output, then verify:
    py -3 UnifiedField\E2EDemo\runner.py verify RUN_ID --root .

Outputs are local: runs\<run-id>\ and forge_inbox\<run-id>\. Open/import the staged asset in Human Forge and confirm the application recognizes it; this script does not automate the Human Forge UI.

### 5. Optional online image fallback

Leave disabled for local-only use. If deliberately enabled, configure all three values in the current PowerShell session:
    $env:HF_ONLINE_IMAGE_URL = "https://provider.example/endpoint"
    $env:HF_ONLINE_IMAGE_KEY = "YOUR_OWN_KEY"
    $env:HF_ONLINE_IMAGE_MODEL = "provider-model-id"

The endpoint must accept JSON with model and prompt fields, Bearer authorization, and return raw image bytes or JSON containing image_base64, b64, or image_url. Provider-specific payload adaptation may be needed. The key is never written to result/ledger. Never commit credentials. Any image from this lane is labeled ONLINE; no online request occurs unless all three variables are set.

## PASS, ABSTAIN, FAIL

- PASS / exit 0: Ollama supplied the prompt; image passed PNG/JPEG magic and size checks; Forge inbox copy/manifest staged; disk verification confirmed ledger chain, image hash, and inbox copy. This does not prove the Human Forge UI parsed the image.
- ABSTAIN / exit 2: reason step could not run or PASS prerequisites were not met (including a non-Ollama reason backend). No image fallback occurs after reason failure.
- FAIL / exit 1: invalid/placeholder image, image generation failure, Forge staging failure, or verification failure.

## Tests

Standard-library tests with fake backends:
    py -3 -m unittest -v UnifiedField\E2EDemo\test_runner.py

## Honest negatives / unfinished work

- Cloud cannot reach Ollama/ComfyUI bound to Zach's loopback; the real run must happen on the TUF.
- CUDA driver, exact GPU/VRAM, checkpoint compatibility, and performance are unverified.
- ComfyUI workflow compatibility depends on installed version/checkpoint.
- Inbox staging is a file handoff, not proof of Human Forge UI ingestion or a produced GLB.
- Online endpoint contract is generic; provider-specific adaptation may be required.
- Fake-backend unit tests do not establish a real local generation run.
- No telemetry, background service, automatic upload, publishing, payment, or external contact is implemented.
