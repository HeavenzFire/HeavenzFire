# HeavenzFire Image Studio — owned local runtime

Status: self-hosted ComfyUI route implemented in this branch. Live workstation launch and first generated image remain **NOT RUN from this GitHub session**.

## Architecture

- Browser UI served by the local Node.js service.
- Node service binds to `127.0.0.1` only; it is not exposed to the public network.
- The only inference backend is the user's own ComfyUI instance at `http://127.0.0.1:8188` (override only with another HTTP loopback URL).
- Workflow uses an installed SD 1.5-compatible checkpoint, CLIP text encoders, KSampler, VAE decode, and SaveImage.
- Image bytes and JSON provenance receipts are stored on the user's own disk.
- No Workers AI, FLUX API, Replicate, Hugging Face hosted inference, or other paid inference endpoint is called.

## Requirements

- Node.js 22 or newer (native WebSocket support is used for event-driven ComfyUI completion).
- ComfyUI running on loopback at port 8188.
- An installed compatible checkpoint, configured by `COMFY_CHECKPOINT` (filename only).
- `STUDIO_API_TOKEN` set to a random value of at least 32 characters.
- Optional `HF_IMAGE_STUDIO_DIR` to select the storage directory. On Windows the default is `D:\\HeavenzFire\\ImageStudio`; otherwise it is `apps/image-studio/data`.
- Optional `COMFY_WIDTH` and `COMFY_HEIGHT` (multiples of 64, 256–768). Default 512×512.

## Start on Windows PowerShell

From `apps/image-studio`:

```powershell
$env:STUDIO_API_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:COMFY_CHECKPOINT = "RealisticVisionV5.1_fp16.safetensors"
$env:HF_IMAGE_STUDIO_DIR = "D:\\HeavenzFire\\ImageStudio"
npm start
```

Open `http://127.0.0.1:8787` and paste the token into the Studio. Do not save the token in the repository, browser localStorage, scripts, or logs. If the checkpoint filename differs, use the exact installed filename.

## API

- `GET /` — local Studio UI.
- `GET /api/health` — live ComfyUI reachability and selected checkpoint; request has no client-imposed timeout.
- `POST /api/generate` — bearer-authenticated real generation; prompt 1–2048 characters, steps 1–30, optional integer seed.
- `GET /api/assets/{uuid}` — bearer-authenticated saved image.
- `GET /api/receipts/{uuid}` — bearer-authenticated provenance receipt.
- `GET /api/history` — bearer-authenticated latest receipts.

## Guardrails

- Localhost binding only. The ComfyUI endpoint must also resolve to a loopback host.
- FIFO generation queue; one image job at a time. Completion is delivered by ComfyUI WebSocket events (`execution_success`, `execution_error`, or `execution_interrupted`); no history polling loop or generation deadline is used.
- 50 successful generations per UTC day, 1,000 assets, 4 GiB total image storage, 8 MiB per image.
- UUID-only asset paths, bounded JSON request bodies, bearer authentication, no CORS.
- SHA-256 receipts record the actual seed used, prompt, checkpoint, sampler job ID, image format and byte count.
- No automatic online fallback. If ComfyUI is offline or its checkpoint is missing, generation fails visibly. Once accepted, a job remains attached to its event stream until ComfyUI reports a terminal event or the connection itself fails; no arbitrary generation deadline is imposed.
- This is a local single-user service, not a public multi-user server. Do not bind it to 0.0.0.0 or expose port 8787 to the internet.

## Provider independence

The hosted Cloudflare Worker implementation and its deployment configuration have been removed from this application. There is no hosted-inference fallback or provider-specific deployment route in this package.

## Validation status

Automated unit tests cover request validation, token checks and image signatures. Runtime requires Node.js 22+ for native WebSocket support. Local service integration against the actual workstation's ComfyUI, first image generation, disk persistence and output inspection are separate live gates and must not be marked passed until run on that workstation.
