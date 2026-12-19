# Sovereign Lifelike Avatars — Steve + Aristotle

Owner/decision authority: **Zachary Dakota Hulse**. Builder: GPT. Conductor: Muse. Local inference component: Ollama.

## 1. Channel architecture

There are exactly **2 channels**: `CHANNEL-STEVE` and `CHANNEL-ARISTOTLE`. Each channel points to one immutable, versioned local package. A package contains a manifest, reference-still inventory, sculpt/model asset inventory, skin/material inventory, hair/beard inventory, clothing, eye/gleam rig, ears, hands, gestures, full-body rig, facial/lip-sync data, voice configuration, persona configuration, version/hash, and provenance references. In this branch both packages are **SPEC ONLY**: no model, rig, material, or voice assets are persisted.

A flip is precisely: (1) require sentence boundary, (2) read existing package from its registered local path, (3) recompute SHA-256 over persisted package files, (4) reject hash/style/claim/schema failures, (5) verify provenance chain, (6) evaluate ternary activation gate, (7) restore that channel's independent session state, (8) force that channel's voice switch OFF, (9) set active channel, (10) append flip record. The flip path contains no generator, image-generation API, sculptor, rig builder, renderer, or cloud model call. No daily-limit/quota check exists in the local flip/load path: this is an ownership design using local compute/storage, **not limit evasion**.

Flip latency target: **0 ms (proposal only; not measured and not a performance claim)**. Per-channel state is preserved in a channel-keyed session map. A mid-sentence flip is rejected/deferred until a sentence boundary; no partial utterance is silently transferred. Voice remains OFF on each flip; only separately evidenced, per-channel consent can enable it, and revocation is immediate. Integrity, provenance, or critical -1 failures leave the target inactive. Gate 0 permits branch-preview loading only, never production.

## 2. Package matrix

| Component | CHANNEL-STEVE | CHANNEL-ARISTOTLE | Gate |
|---|---|---|---:|
| Identity/persona | Stanford-era Jobs-inspired; no exact-face claim | Ancient Greek elder philosopher; no exact-face claim | 0 |
| Reference stills | Prior-chat stills are references only | Prior-chat still is reference only | 0 |
| Sculpt/model | Photoreal target; absent | Photoreal full-body target; absent | 0 |
| Skin/materials | Realistic skin target; absent | Elder skin target; absent | 0 |
| Hair | Natural hair target; absent | Natural elder hair target; absent | 0 |
| Beard | Absent by clean-shaven spec | Present and required; asset absent | 0 |
| Clothing | Black turtleneck; asset absent | Himation; asset absent | 0 |
| Eyes/gleam rig | Gleam target; absent | Gleam target; absent | 0 |
| Ears/hands | Anatomical targets; absent | Anatomical targets; absent | 0 |
| Gestures | Restrained presentation; absent | Measured philosophical; absent | 0 |
| Full-body rig | Specified; absent | Specified; absent | 0 |
| Facial/lip-sync | Specified; absent | Specified; absent | 0 |
| Voice direction/consent | OFF; permission PENDING | OFF; exact voice unknown, not granted | 0 |
| Local inference persona | Ollama adapter; not validated | Ollama adapter; not validated | 0 |
| Provenance manifest | Hash-chain schema present | Hash-chain schema present | 0 |
| Version/hash | v0.1.0-spec; digest on package write | v0.1.0-spec; digest on package write | 0 |

Steve: clean-shaven, black turtleneck, gleam eyes. Steve likeness/voice permissions are **PENDING, not granted**. Aristotle: elder, full-body, himation, beard, gleam eyes. Aristotle's exact face and voice are **unknown (-1)**; no exact claim is permitted. Cheese/cartoon/3D-animation style tags are rejected. No exact-face or exact-voice claims are permitted for either channel.

## 3. Local package build and storage

Example local layout (paths are user-owned; this repository contains no media payloads):

```text
owned_avatar_store/
  steve/
    manifest.json
    package.sha256
    assets/
      reference/
      model/
      materials/
      rig/
      face/
      voice/       # empty/disabled until lawful permission
  aristotle/
    manifest.json
    package.sha256
    assets/        # same component classes
  session/
    steve.json
    aristotle.json
  provenance/
    ledger.jsonl
```

Create the two **manifest-only specifications** with `write_package_spec("steve", Path(...))` and `write_package_spec("aristotle", Path(...))`. This writes metadata and a digest, not the avatar assets. Populate actual assets only through a separately authorized, local build workflow; then include every asset in the package directory and recompute the digest. Never mutate a package in place after registration: write a new version, verify it, then register that version. Keep the old version for rollback.

## 4. Gates and consent

Ternary: **+1** = evidenced/measured PASS; **0** = specified/reconstructed but untested; **-1** = unknown/failed/blocked. Aggregation is deterministic: any -1 => -1; all +1 => +1; otherwise 0. Branch activation at 0 is preview-only. Production requires every critical gate +1, all clearances, and explicit owner go; this branch hard-forces production BLOCKED regardless. Critical production gates: package integrity, provenance integrity, permissions, local-only egress, asset completeness. Current critical blockers: asset completeness 0; Steve permissions 0/PENDING; Aristotle exact face/voice unknown -1; egress audit 0; owner go 0; production clearance 0.

Voice consent is a per-channel kill switch, default OFF. Flip forcibly leaves the target channel OFF. A grant requires separately supplied documented permission; revocation sets OFF synchronously. Steve permission is PENDING; Aristotle permission is unknown/not granted. No synthesized voice is included.

## 5. Local-only boundary

Only loopback endpoints (`localhost`, `127.0.0.1`, `::1`) are accepted. Ollama transport is injected and local-only; transport failures propagate, with no cloud fallback. The adapter is not a complete inference integration. No telemetry is targeted; target 0, verified 0 until a real process/network egress audit is run. Dependencies and renderer internals require a separate audit.

## 6. Minis

- **Builder:** package schemas, registry, flip controller, per-channel consent, gates, local endpoint guard, Ollama adapter boundary, hash-chain ledger, config, and tests. All asset/renderer/model internals remain STUB/SPEC (0).
- **Tester:** test cases cover flip path, hash, state isolation, consent, tags, claims, ledger, endpoint rejection, quota independence, and production gates. Tests written are not tests run; run count in this task remains 0 unless separately executed with recorded output.
- **Adversary:** attacks to test: hidden recreation in flip path; consent leakage; ledger rewrite/forgery; telemetry through dependencies; Steve permission creep; Aristotle exact-likeness creep; cheese laundering; cloud renderer/model quota dependency. Fixed-with-tested-evidence: 0.
- **Documenter:** build packages once locally, freeze and hash them, register immutable versions, flip only at sentence boundaries, audit process egress, inspect gates and ledger, back up packages and ledger, and verify restore from backup. Do not activate production while any gate is 0/-1.

## 7. Phases to built-out / no-recreate proof

1. **Scaffold/spec** — present in this branch. Exit: import/type checks and tests pass. Planned evidence: source review proving no generation dependency in flip path. Run: 0 here.
2. **Persist two package versions locally** — build model/rig/material assets once on owned hardware under appropriate rights; freeze package directories. Exit: full asset inventory and stable SHA-256. Run: 0 here; packages built: 0.
3. **Local restore/flip** — load Steve → Aristotle → Steve from disk. Exit: package hashes unchanged; instrumented generator/sculpt/rig/render invocation counter remains 0; state restores per channel. Run: 0 here; flips evidenced: 0.
4. **Egress and dependency audit** — deny non-loopback traffic at OS/network boundary and inspect process/dependency egress. Exit: captured audit proves no outbound requests during load/flip/inference. Run: 0; telemetry verified: 0.
5. **Consent/rights clearance** — record documented permissions and separate voice consent; maintain kill switch OFF absent consent. Exit: legal/consent evidence and revocation test. Run: 0; clearances: 0.
6. **Production qualification** — independently execute complete tests, restore/rollback, performance, security, accessibility, and owner acceptance. Exit: all critical gates +1 and owner go. Branch config continues to force BLOCKED until separately changed under explicit authorization. Run: 0; production remains BLOCKED.

No-recreate proof requires logs that correlate each flip with the same persisted package hashes and a measured generation/sculpt/rig/render call count of exactly 0. No-daily-limit proof is a local ownership proof: repeated offline flips/inference on owned compute, no platform-generation calls, and egress capture showing no cloud dependency. A test loop alone is not proof of a deployed system.

## 8. What this does not do

It does not build persisted model/rig/material packages in this chat, generate images, synthesize voices, grant any likeness/voice permission, claim exact face/voice, evade platform limits, merge, send, upload, deploy, or raise empirical status. Prior-chat images are reference stills only. Scaffold + tests written != avatars built != lifelike proven.

## 9. Runbook

From repository root: `python -m pytest sovereign_avatars/tests -q`. Then create manifest-only specs using the helper in `packages.py`; inspect the resulting hashes; never mistake these manifests for completed avatar packages. Before any local renderer/inference deployment, audit all dependencies and OS-level egress. Keep production disabled.
