# Ψ Unified Creative Suite — Online Control Plane

Status: **branch scaffold / deployment not yet performed** (2027-01-02).

The goal is one browser workspace for Image Studio, Video Studio, and ComfyUI-backed workflows, with ZDH retained as the private GPU execution node.

## Operating model

- **Online control plane:** static web UI on Cloudflare Pages (or equivalent) behind Cloudflare Access.
- **Authenticated edge:** Cloudflare Worker validates Access identity and routes only documented suite operations.
- **Private execution node:** outbound Cloudflare Tunnel from ZDH to a loopback-only HeavenzFire broker. No inbound router ports.
- **Local engines:** Image Studio and Video Studio adapters call ComfyUI on 127.0.0.1:8188. ComfyUI itself is never exposed to the public network.
- **One asset library:** shared asset IDs, provenance, thumbnails, exports, and receipts across image/video workflows.
- **One scheduler:** concurrency 1 on the GTX 1650 4GB; memory/VRAM admission gate; no duplicate queue; no hidden fallback.

## Security invariants

1. ZDH broker binds to 127.0.0.1 only; the tunnel targets that broker, not ComfyUI, Blender's current bridge, or arbitrary local ports.
2. The broker exposes named operations only (health, capabilities, list assets, submit image job, submit video job, job status, fetch receipt, fetch generated asset). No shell, arbitrary Python, arbitrary file path, arbitrary URL fetch, or arbitrary ComfyUI workflow injection.
3. Online requests require a verified Cloudflare Access identity. The Worker verifies the Access JWT signature, issuer, audience, expiry, and required identity claims; no trust in client-supplied identity headers.
4. Enforce per-user quotas, body-size limits, prompt bounds, output-size limits, allowed model/workflow IDs, and one active GPU job.
5. All generated files stay under the configured asset root. Resolve paths and reject traversal/symlinks outside that root.
6. No public ComfyUI, Image Studio, Video Studio, Blender bridge, or raw filesystem endpoint.
7. No secrets in Git. Tunnel credentials, Access configuration, and signing keys stay in the workstation/Cloudflare secret stores.
8. Preserve event-driven job completion via ComfyUI WebSocket; do not add polling or arbitrary generation timeouts.

## Shared receipt contract

Use `receipt.schema.json` for a common receipt envelope. Each engine adapter records its own engine/model/workflow identifiers and parameters. SHA-256 hashes prove byte identity, not signer identity; signed receipts are a later optional hardening step.

## Current measured foundations

- Image Studio: local Node service at 127.0.0.1:8787; health previously returned `ok:true` and `generationEnabled:true`.
- Video Studio: local Node service at 127.0.0.1:8790; health and history previously returned HTTP 200.
- ComfyUI: local service at 127.0.0.1:8188; AnimateDiff-Evolved and `mm_sd_v15_v2.ckpt` installed.
- Actual animation proof: 8-frame animated WebP (256×256) and H.264 MP4 conversion previously verified.
- Recovered Video Studio library item: ID `abaf1a14-ef67-4fc1-8c1f-34fda90181f3`; 92,242 bytes; SHA-256 `7eba5abe500c7f21c892344851e90062ea92d5519f9329476b9db4c1ef4c159d`; marked `recoveredFromComfyUI:true`.
- Fresh Video Studio UI-to-ComfyUI generation after the WebSocket repair remains **NOT RUN**; last observed RAM was below the 1.25 GiB gate. Do not infer it passed.
- No Cloudflare Pages deployment, Worker deployment, Access policy, or live tunnel route is claimed by this branch.

## Least-quota execution order

1. Reuse existing ComfyUI models, workflows, and local services; no new model downloads.
2. Implement and test the local broker contract with mocked adapters first; then connect existing Image Studio and Video Studio routes.
3. Deploy static UI and Worker only after the broker contract and auth tests pass.
4. Configure Cloudflare Access and outbound tunnel without exposing local engine ports.
5. Run one minimal image job and one minimal animation job sequentially only when RAM/VRAM gates permit; verify asset retrieval and receipts end-to-end.
6. Record exact deployment IDs, branch/commit SHA, CI run IDs, job IDs, output SHA-256, and measured limits. A hosted UI alone is not proof of GPU execution.

## Acceptance gates

- [ ] Branch CI passes; schema validation and adapter contract tests pass.
- [ ] Access-protected online UI loads for an authorized identity; unauthenticated request denied.
- [ ] Tunnel reaches only the loopback broker; direct ComfyUI port remains unreachable publicly.
- [ ] Image and video job submission use distinct allowlisted adapters and the same asset/receipt library.
- [ ] Duplicate GPU jobs are serialized; memory gate rejects jobs before enqueue.
- [ ] Completion is event-driven; receipt is written only after output verification and SHA-256 calculation.
- [ ] Browser can retrieve the exact asset and receipt through the authenticated edge.
- [ ] No paid inference provider, new model download, or public local-service listener is introduced.

## Unified agent core (implemented on this branch)

`agent.mjs` is a dependency-free Node.js orchestration core. It is not yet the online broker or a live engine adapter. It provides:

- One serialized execution lane shared by image, video, and explicitly allowlisted workflow adapters.
- Server-side operation and parameter allowlists; client-supplied workflow graphs, arbitrary node graphs, shell, Python, paths, and URLs are not accepted by this core.
- Resource admission before queueing (default 1.25 GiB free system RAM and 512 MiB free VRAM).
- Per-user queue limits, daily weighted quota accounting, idempotency keys, and failed-attempt quota consumption.
- Atomic local job-state persistence across restarts. Jobs interrupted while queued/running are marked failed and are never silently replayed.
- Output canonicalization under the shared assets root, size validation, SHA-256 receipts, and atomic receipt writes.
- Failure receipts contain an error and no fabricated output metadata.

### Default quota weights

| Operation | Units |
|---|---:|
| Text-to-image | 1 |
| Image-to-image | 1 |
| Comfy workflow (server-allowlisted ID only) | 2 |
| Text-to-animation | 4 |
| Image-to-video | 4 |

Default daily allowance is 12 units per authenticated user; default queued+running allowance is 2. These are policy defaults, not a claim of an active production quota service. Production identity and durable quota enforcement must be anchored at the authenticated broker/edge, with the local ledger treated as the execution-side record.

### Local test

From this directory, run:

```powershell
node --check agent.mjs
node --test agent.test.mjs
```

The tests use mock adapters and temporary directories; they do not invoke ComfyUI or consume GPU inference quota.

### Not yet connected / NOT RUN

- No live Image Studio, Video Studio, or ComfyUI adapter is wired into this core yet.
- No local HTTP broker, Cloudflare Worker, Pages deployment, Access JWT validation, or tunnel route is deployed.
- No live image or video generation is triggered by these tests.
- Agent core state is persisted locally; cross-device, multi-instance quota coordination still requires a single authoritative ledger/lock or database with transactional reservations before horizontal scaling.
- Receipts are SHA-256 integrity records, not cryptographic signatures or proof of trusted authorship.

### Private ComfyUI event adapter

`comfyui-adapter.mjs` adds the provider-facing execution adapter. It accepts only trusted server-side workflow builder functions, connects to ComfyUI's loopback WebSocket, submits one prompt, waits for the matching terminal execution event, retrieves that prompt's history once, and copies the selected output into the shared asset directory. It does not poll, add generation timeouts, expose ComfyUI, or accept client-supplied workflow graphs. The adapter has a 128 MiB hard maximum output bound; each workflow builder sets a lower per-operation bound and a fixed output node/type.

The adapter is tested with a fake WebSocket and fake HTTP responses. This proves adapter protocol handling, not a live ComfyUI render. No production workflow builder is shipped yet; the existing Image Studio and Video Studio implementations still need to be wrapped as trusted builders and their output-node IDs verified against the installed ComfyUI node registry.
