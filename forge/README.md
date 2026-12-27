# HeavenzFire Forge

**An open-source home for building, running, sharing and preserving software.**

Forge is the local-first foundation for a self-hostable development platform. This first vertical slice provides a browser workspace explorer and text editor backed by a small Node.js service.

## Current MVP boundary

- Browser workspace explorer.
- Read and save existing text files (1 MiB per-file limit).
- Workspace path containment and symlink rejection.
- Protected paths: Git metadata, dependency folders, and environment-secret files.
- Localhost-only network binding.
- No telemetry, advertising, analytics, or third-party runtime calls.
- No terminal or arbitrary command execution exposed through HTTP.
- No external dependencies; Node.js built-ins only.

This is deliberately a **local development MVP**, not yet a multi-user hosted service. Do not put it on a public interface. Remote deployment requires a separately reviewed authentication gateway, tenant isolation, worker sandboxing, quotas, backup/restore, and abuse controls.

## Run

Requires Node.js 20 or newer.

```powershell
cd forge
npm test
npm start
```

Open http://127.0.0.1:8787. By default, the workspace root is the repository root (the parent of this folder). Override it with `FORGE_WORKSPACE`; override the port with `FORGE_PORT`.

## Product direction

1. **Forge Core** — workspace lifecycle, project manifests, editor, terminal broker, Git operations.
2. **Forge Compute** — isolated ephemeral workers, resource quotas, reproducible build images.
3. **Forge Git** — self-hosted Git smart HTTP/SSH, repositories, branches, reviews, issues, releases.
4. **Forge CI** — declarative pipelines, signed artifacts, provenance and independent test evidence.
5. **Forge Registry** — packages, containers, model and asset registries with portable formats.
6. **Forge Mesh** — federated instances and opt-in worker exchange; no hidden cross-device execution.
7. **Forge Identity** — passkeys, scoped tokens, organization roles, audit and recovery.

## Non-negotiable engineering principles

- Self-host first; hosted deployment is an optional distribution of the same software.
- No telemetry by default; no analytics beacons or advertising.
- Data portability and documented export formats.
- No mandatory paid account, proprietary model, or single-vendor runtime.
- Secure defaults: private networking, least privilege, explicit worker enrollment.
- Separate measured capabilities from roadmap claims.
- Keep user projects and secrets out of platform telemetry; ideally, keep telemetry absent.
- Build and test on feature branches; never force-push or write to the default branch.

## License

AGPL-3.0-or-later is the proposed platform license for network-use source availability. Confirm the repository-wide licensing policy before release.
