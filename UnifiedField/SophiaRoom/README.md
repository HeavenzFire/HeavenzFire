# Sophia Room G3\n\nComposes the existing loopback Avatar Body with a deterministic 16-joint humanoid pose rig and the existing SHA-256 append-only evidence ledger.\n\n## Honest implementation boundary\n- The rig defines 16 joints, parent links, per-axis rotation limits, and deterministic idle/greet clips. It is a pose/animation data model, not a rendered or skinned 3D avatar; the room renderer must consume its state.\n- Successful perception, movement, pose, and animation commands append evidence. Rejected commands do not append success evidence. Ledger tampering is detected.\n- Physical actuation remains disabled.\n- The existing HTTP server binds to 127.0.0.1. This establishes the listener boundary for that service, not zero egress for the host or all processes. No packet capture/firewall audit has been performed.\n\n## Tests\nRun on Node.js 18+:\n\n    node --test UnifiedField/SophiaRoom/sophia-room.test.cjs\n    node --test UnifiedField/AvatarBody/avatar-body.test.cjs\n    node --test UnifiedField/FieldCore/evidence-ledger.test.cjs\n\nSophia's separate 49/49 verifier was not available in this repository tree or execution context. Compatibility remains unverified until its exact package is run.\n

## Canonical sigil identity integration (W3-1)

The room resolves identity markers through `sigil-registry.cjs`, backed by `docs/identity/sigils/registry.json`. The default canonical identity is `sophia`; callers may select another registered canonical ID explicitly with `canonicalSigilId`. Model inference must never silently change this selection.

`snapshot().identity` exposes `canonicalId`, `displayName`, `registryId`, the relative asset key, and provenance metadata. `readSigilSvg(id)` returns the locally stored SVG master after path and safe-markup checks. The resolver does not fetch remote assets and rejects unknown IDs, path traversal, and symlinked asset files.

Run the focused integration tests:

    node --test UnifiedField/SophiaRoom/sigil-registry.test.cjs
    node --test UnifiedField/SophiaRoom/sophia-room.test.cjs

This is the Sophia Room/extension-facing adapter seam; it does not claim that a separate browser extension package has been installed or deployed.
