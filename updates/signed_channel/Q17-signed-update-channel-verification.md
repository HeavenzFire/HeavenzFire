# Q17 verification record

- Repository: `HeavenzFire/HeavenzFire`
- Work branch: `priority/q17-signed-update-channel`
- Base: `main`
- Scope: signed manifest verification, target/channel binding, artifact
  integrity, safe staging, atomic active/previous pointer, rollback.
- Targets modeled: desktop, IoT, browser extension.
- Test inputs: synthetic payload bytes and ephemeral Ed25519 keys.
- Private signing material: none stored.
- Network/device/browser actions: none.
- Merge: prohibited here; GPT-only branch work.
- Independent Muse verification: pending.
- Zach approval: pending.
- Production rollout: not performed; adapters and deployment integration
  remain follow-on work.

## Acceptance evidence

The accompanying unittest suite covers valid verification, payload tampering,
manifest tampering, unknown keys, target-scope confusion, traversal filenames,
extra unsigned fields, boolean sequence rejection, stage/activate/rollback,
unstaged activation, and corrupt-state fail-closed behavior.

CI results must be attached after the workflow runs. No test pass is claimed
until a runner reports it.
