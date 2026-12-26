# HeavenzFire Agentic Assistant

A loopback-only local task assistant for the HeavenzFire QuantumLab workspace.

## Current capabilities

- Local conversational inference through Ollama (`qwen2.5:0.5b`).
- Workspace listing and bounded text-file reads.
- Local health checks for ComfyUI, Human Forge, Digital Brain, the orchestrator, Avatar Vision, and the Spirit Engine gateway.
- Registered Human Forge lint, build, and launch-gate test commands.
- Local ComfyUI image generation using the installed Stable Diffusion 1.5 checkpoints.
- Proposed workspace file changes require explicit approval; replacements receive a timestamped backup.

## Local run

From the QuantumLab directory:

```powershell
node .\heavenzfire-agentic-assistant.cjs
```

Open `http://127.0.0.1:8792`.

The agent expects:
- Ollama at `http://127.0.0.1:11434`, with `qwen2.5:0.5b`.
- ComfyUI at `http://127.0.0.1:8188`.
- Human Forge at `http://127.0.0.1:4173`.

Image generation uses a fixed, bounded SD 1.5 workflow (20 steps, one image, dimensions limited to 512-768 pixels in 64-pixel increments). Generated images are saved by ComfyUI under `ComfyUI/output`.

## Safety model

- Binds only to `127.0.0.1`.
- Workspace file access is confined to the QuantumLab directory.
- Symbolic-link traversal is rejected.
- No arbitrary shell command tool is exposed to the model.
- Project commands are allowlisted.
- File writes are proposed first and require an explicit approval action.
- The image tool uses only the local ComfyUI service and an allowlisted checkpoint.

This is an early, practical agent foundation—not a claim of unrestricted autonomy. Additional integrations should be added as individually bounded tools with observable results and approval gates where they mutate user data.
