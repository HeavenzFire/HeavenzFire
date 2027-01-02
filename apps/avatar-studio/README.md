# HeavenzFire Avatar Studio

A loopback-first creative workspace connecting Blender, Unreal Engine, Unity, painting, a browser scene editor, optional cloud 3D generation, and the local HeavenzFire model gateway.

## Launch

Requires Node.js 22 or newer. From the repository root:

```powershell
node .\apps\avatar-studio\server.mjs
```

Open **http://127.0.0.1:8790**. The server binds only to loopback. Do not expose it through a tunnel, reverse proxy, or public network. There is no user authentication; loopback binding is intentional.

## Browser scene editor

The interactive scene workspace uses Three.js **r188 / 0.188.0**, loaded as pinned browser modules. It provides:

- Add box, sphere, and cylinder geometry.
- Select objects in the viewport or scene outliner.
- Move, rotate, and scale with viewport transform gizmos.
- Edit object names, numeric world transforms, base colour, roughness, and metalness.
- Import local GLB assets; preserve imported scene hierarchies, materials, skinning, skeletons, and animation clips when the source GLB contains them.
- Inspect imported rig bones, display the skeleton helper, and pose a selected bone using the transform gizmo.
- Export the editable scene as a binary GLB and save it to the local asset vault with SHA-256 metadata.

The scene export uses Three.js GLTFExporter. The exporter supports glTF 2.0 content such as meshes, materials, textures, skins, skeletons, morph targets, animations, lights, and cameras where the input scene and material features are compatible.

This is a browser-based scene editor, **not a complete Blender replacement**. It does not yet implement sculpting, retopology, UV unwrap/edit, weight painting, a full non-linear animation editor, physics authoring, node materials, or a professional render pipeline. Use Blender for those deep authoring tasks and export through GLB/FBX/USD as appropriate. The browser editor currently imports GLB for direct scene editing; other supported file types remain available in the asset library for native desktop tools.

The pinned Three.js browser modules are loaded from jsDelivr, so the 3D editor requires internet access to fetch those modules on first load. The application itself and asset storage remain on loopback.

## Asset library and painting

- Import 3D, native-project, and painting assets into a local asset vault. Imports receive SHA-256 provenance metadata.
- Paint on a 1024 × 1024 2D canvas, load PNG/JPEG/WebP texture references, and save real PNG outputs.
- UV-aware 3D texture painting is performed in Blender Texture Paint or Krita.
- The browser can edit GLB models and export a new GLB without replacing the original imported source.

## Desktop integrations

Blender remains the editable authoring master. Unreal Engine and Unity remain separate real-time/cinematic runtime environments. The integration coordinates them through interchange assets; it does not merge or modify the proprietary engine source code.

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

The Blender authoring endpoint is `POST /api/blender/blockout` with `{"displayName":"Hero"}`. It creates a base humanoid blockout (16 bones), two simple animation clips (Idle/Greet), and three files: the editable `.blend`, a rigged/animated `.glb`, and an `.fbx` interchange export. This is a starting rig/blockout, not a finished custom sculpt, retopologized production character, or captured motion performance. The worker is a fixed, repository-owned Python script; it does not execute model-written Python or accept arbitrary Blender commands. Its outputs are imported to the local asset library with SHA-256 provenance.

## Agent director

The planner defaults to `http://127.0.0.1:11800/v1/chat/completions` and model `heavenzfire-qwen-0.5b`. Override with `HEAVENZFIRE_AI_URL` and `HEAVENZFIRE_AI_MODEL`. The model gateway URL must be HTTP loopback. Plans are parsed and validated against a static capability allowlist. The model cannot issue shell commands, execute arbitrary code, open arbitrary paths, publish externally, or control physical devices. Gateway status remains unverified until a live planning request succeeds.

The agent is a constrained creative director, not an unrestricted general-purpose agent. The first scene tool set handles primitive creation, object transforms/materials, GLB load/export, and basic rig inspection. Advanced Blender sculpt/retopology/UV and animation authoring, painting/UV workflows, video, sound, asset validation, and engine project builds still need dedicated typed tool contracts, runtime integrations, permissions, verification, and tests.

## Optional online 3D providers

These integrations can use paid credits. Nothing is submitted until a user acts in the studio; no provider credential is sent to the browser.

- **Meshy:** set `MESHY_API_KEY`. Uses the v2 one-call textured Text-to-3D route, asks for PBR and A-pose, and requests GLB + FBX. Default geometry model: `meshy-7.5`; texture model: `meshy-7`. Overrides: `MESHY_MODEL`, `MESHY_TEXTURE_MODEL`.
- **Tripo:** set `TRIPO_API_KEY`. Uses the v3 Text-to-Model endpoint at `openapi.tripo3d.com`. Default model: `v3.5-20261108`; override: `TRIPO_MODEL`.

Meshy documents a 30-credit textured one-call example. Tripo also meters requests. Check current account pricing before generation. Provider model URLs expire; download valuable outputs into the local vault promptly.

## Interchange pipeline

| Format | Use |
|---|---|
| `.blend` | Editable Blender master |
| `.glb/.gltf` | Portable geometry, material, skin, and animation interchange |
| `.fbx` | Rigged characters, skeletons, morphs, and animation between desktop tools |
| `.usd/.usda/.usdc/.usdz` | Layered scenes where supported |
| `.png/.tga/.exr/.tif/.psd/.kra` | Textures, masks, painting, and renders |
| `.obj` | Static geometry fallback |

Keep editable source projects alongside exported interchange files and provenance. Unreal and Unity native projects are not interchangeable.

## Video is next

The next product slice is Video Studio: text/image-to-video adapters, motion capture, rig retargeting, scene assembly, render queue, and export receipts. Video generation is not enabled by this editor slice.

## Test

```powershell
npm --prefix .\apps\avatar-studio run check
npm --prefix .\apps\avatar-studio test
```

Tests cover scene-editor transform validation, supported primitive types, asset import, loopback host validation, local planner tool restrictions, and mocked 3D-provider requests. They do not prove that a desktop app, cloud provider account, GPU, or live model gateway is connected.
