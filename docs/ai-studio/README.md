# HeavenzFire Local AI Studio

Status: initial architecture and safety baseline. No runtime is installed or launched by this repository change.

## Purpose

Provide a reproducible, local-first creative AI workstation for image generation and editing. GitHub stores source, workflows, setup instructions, model metadata, checksums, and test fixtures. It is not itself a GPU inference host.

## Runtime strategy

- Primary interface: ComfyUI, because its node workflows are portable, inspectable, and easy to version.
- Optional later adapters: AUTOMATIC1111 and InvokeAI. Do not install all interfaces on the constrained workstation at once.
- Initial model family: Stable Diffusion 1.5-class checkpoints and small workflows, subject to model license and provenance review.
- FLUX and larger SDXL workflows are deferred until hardware and memory headroom are measured.
- One inference workload at a time on the current constrained workstation. Avoid parallel model servers and background downloads.

## Separation of concerns

| Location | Contents |
|---|---|
| Git repository | setup scripts, workflow JSON, tests, model manifest, documentation |
| D:\\HeavenzFire\\AI-Studio | application checkout and Python environment |
| D:\\HeavenzFire\\Models | model weights, LoRAs, VAEs and embeddings |
| D:\\HeavenzFire\\AI-Outputs | generated outputs and user-selected deliverables |
| Independent backup | verified model inventory, workflow snapshots and selected outputs |

Large model weights, generated media, private inputs, credentials, and machine-specific state must not be committed to ordinary Git history.

## Installation principles

1. Inventory free disk space, GPU model/VRAM, system RAM, Python and driver versions before installation.
2. Keep model files on D: and reference them using documented ComfyUI extra-model-path configuration.
3. Pin application revisions and Python dependencies after a tested install; avoid unbounded `latest` installs.
4. Download only models whose source and license have been checked. Record source page, exact revision, file size and SHA-256 in the local inventory.
5. Do not store access tokens in workflow JSON, scripts, GitHub Actions logs, or repository files.
6. Do not install or start cloud GPU services without separate explicit approval and cost disclosure.

## First milestone

A portable ComfyUI setup guide, model inventory schema, workflow directory, and offline validation checks. A later implementation may add a bounded installer and health-check script after the workstation's exact GPU/driver state is confirmed.

## Acceptance gates

- [ ] Setup documentation distinguishes local inference from GitHub hosting.
- [ ] Model manifests record provenance, license, revision, size and SHA-256.
- [ ] No model binaries, credentials, private images or generated personal assets enter Git.
- [ ] Workflow JSON validates without requiring a GPU.
- [ ] A clean restore of workflows and manifests is tested.
- [ ] First local generation is measured for runtime, peak RAM, VRAM and output integrity.
- [ ] Optional UI adapters remain disabled until separately tested.

## Hardware note

The current workstation has previously been reported as an 8 GB RAM laptop with a GTX 1650-class 4 GB VRAM GPU. Treat this as provisional until re-inventoried. The first workflow must be sized for the measured device, not assumed specifications.
