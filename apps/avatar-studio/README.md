# HeavenzFire Avatar Studio

Loopback-first workspace connecting Blender, Unreal Engine, Unity, Krita, local asset storage, optional cloud 3D generation, and the local HeavenzFire model gateway.

## Launch

Requires Node.js 22 or newer. From the repository root:

```powershell
node .\apps\avatar-studio\server.mjs
```

Open **http://127.0.0.1:8790**. The server binds only to loopback. Do not expose it through a tunnel, reverse proxy, or public network. There is no user authentication; loopback binding is intentional.

## Implemented foundation

- Import 3D, native-project, and painting assets into a local asset vault with SHA-256 provenance metadata.
- Preview GLB assets in an interactive browser 3D viewport.
- Paint on a 1024 × 1024 canvas, load PNG/JPEG/WebP texture references, and save real PNG outputs.
- Launch configured Blender, Unreal, Unity, and Krita executables through fixed server-side executable slots. There is no arbitrary HTTP shell or model-generated code execution.
- Submit optional text-to-3D tasks to Meshy v2 or Tripo v3, query their status once on user request, and retrieve temporary output links.
- Ask the local model to plan a workflow with four fixed tools: inspect assets, inspect the Avatar Body agent registry, launch a configured desktop app, or submit a 3D task. The human reviews the plan and explicitly approves execution; cloud generation requires a separate credit-approval checkbox.

The browser viewport is a GLB inspector, not a substitute for Blender's full mesh editor. The 2D canvas exports PNG artwork; UV-aware mesh texture painting is performed in Blender Texture Paint or Krita.

## Desktop integrations

Set absolute executable paths in the server environment:

```powershell
$env:BLENDER_EXE = 'C:\Path\To\blender.exe'
$env:BLENDER_PROJECT = 'D:\HeavenzFire\AvatarStudio\Project.blend'
$env:UNREAL_EDITOR_EXE = 'C:\Path\To\UnrealEditor.exe'
$env:UNREAL_PROJECT = 'D:\HeavenzFire\AvatarStudio\Project.uproject'
$env:UNITY_EDITOR_EXE = 'C:\Path\To\Unity.exe'
$env:UNITY_PROJECT = 'D:\HeavenzFire\AvatarStudio\UnityProject'
$env:KRITA_EXE = 'C:\Path\To\krita.exe'
$env:KRITA_PROJECT = 'D:\HeavenzFire\AvatarStudio\Concepts.kra'
node .\apps\avatar-studio\server.mjs
```

Project paths are optional. When configured, they must exist. An integration is not marked installed unless its configured executable exists.

## Local agent

The planner defaults to `http://127.0.0.1:11800/v1/chat/completions` and model `heavenzfire-qwen-0.5b`. Override with `HEAVENZFIRE_AI_URL` and `HEAVENZFIRE_AI_MODEL`. The model gateway URL must be HTTP loopback. Plans are parsed and validated against the static capability allowlist. The model cannot issue shell commands, execute code, open arbitrary paths, publish externally, or control physical devices. Gateway status remains unverified until a live plan request succeeds.

## Optional online 3D providers

These integrations can use paid credits. Nothing is submitted until a user acts in the studio; no provider credential is sent to the browser.

- **Meshy:** set `MESHY_API_KEY`. Uses the current v2 one-call textured Text-to-3D route, asks for PBR and A-pose, and requests GLB + FBX. Default geometry model: `meshy-7.5`; texture model: `meshy-7`. Overrides: `MESHY_MODEL`, `MESHY_TEXTURE_MODEL`.
- **Tripo:** set `TRIPO_API_KEY`. Uses the v3 Text-to-Model endpoint at `openapi.tripo3d.com`. Default model: `v3.5-20261108`; override: `TRIPO_MODEL`.

Meshy documents a 30-credit textured one-call example. Tripo also meters requests. Check current account pricing before generation. Provider model URLs expire; download valuable outputs into the local vault promptly.

## Interchange pipeline

| Format | Use |
|---|---|
| `.blend` | Editable Blender master |
| `.glb/.gltf` | Portable geometry/material preview |
| `.fbx` | Rigged characters, skeletons, morphs, animation |
| `.usd/.usda/.usdc/.usdz` | Layered scenes where supported |
| `.png/.tga/.exr/.tif/.psd/.kra` | Textures, masks, painting, renders |
| `.obj` | Static geometry fallback |

Keep editable source projects alongside exported interchange files and provenance. Unreal and Unity native projects are not interchangeable.

## Video is next

The next slice is Video Studio: text/image-to-video adapters, motion capture, rig retargeting, scene assembly, render queue, and export receipts. Video generation is not enabled in this foundation.

## Test

```powershell
npm --prefix .\apps\avatar-studio run check
npm --prefix .\apps\avatar-studio test
```

Provider tests use mocked HTTP; they do not spend credits. Passing tests do not prove a live API account, installed desktop app, engine project, GPU, or agent gateway connection.
