# HeavenzFire desktop connection and collaborator onboarding

Status: implementation proposal on a worker branch. This document does not claim ZDH is connected or that any Windows-side service was started.

## Goals and trust boundary

- Connect only to Zach-authorized ZDH hardware and services.
- Prefer local loopback and outbound authenticated connections; do not expose local ports publicly.
- Keep local inference independent of paid inference-provider quotas.
- Treat GitHub Actions runner code as executable code on the host. Zach reviews the exact workflow revision before manual dispatch.
- No credentials in source, chat, artifacts, logs, issue comments, or collaborator handoff documents.
- No remote shell, arbitrary path, arbitrary URL, arbitrary script, automatic PR execution, or silent service mutation.

## Topology

```text
Zach / ZDH (Windows, least-privilege account)
  ├─ UnifiedField dashboard: http://127.0.0.1:8765/
  ├─ PeerLink: 127.0.0.1:18990 (TCP probe only)
  ├─ local orchestrator: 127.0.0.1:18797 (HTTP path must be confirmed)
  ├─ Ollama: http://127.0.0.1:11434/api/tags
  ├─ poller: optional; configure only after its real local endpoint is confirmed
  └─ local Desktop Commander / native MCP adapter (loopback + local auth)
          │ outbound HTTPS initiated by ZDH
          ▼
  repository-scoped GitHub self-hosted runner
          │ manual, fixed-operation workflow only
          ▼
  GitHub repository / branch evidence
```

The runner is a bounded job channel, not interactive screen streaming. For an interactive MCP client, use the native local MCP bridge already under review in PR #237; do not publish its local bearer token or bind it to a public interface.

## Endpoint policy

The default probe implementation is deliberately narrow:
- UnifiedField: GET `http://127.0.0.1:8765/`
- PeerLink: TCP connect to `127.0.0.1:18990`
- Ollama: GET `http://127.0.0.1:11434/api/tags`
- Orchestrator: optional HTTP URL supplied by Zach after confirming the actual health path.
- Poller: optional HTTP URL supplied by Zach after confirming the actual health path.

All HTTP probe targets must use an IPv4 127/8 or IPv6 ::1 literal; hostnames (including localhost), unspecified addresses, and non-loopback addresses are rejected. Redirects are not followed. No response body, model inventory, environment, username, filesystem listing, or credentials are emitted. Only service name, reachability, and HTTP status are reported.

## Quota-free self-hosted runtime

"Quota-free" means no per-request paid hosted inference meter is required for the configured local path. It does not mean unlimited compute, storage, power, or model capability. The default inference route is Ollama on loopback with a locally installed model. There is no silent hosted fallback. If local inference is unavailable, the task remains queued or returns an explicit unavailable status.

Recommended operating rules:
1. Pin model names and record model file digests in a local inventory; do not download or replace models automatically.
2. Set per-task timeout, context/token ceiling, concurrency ceiling, and disk reserve.
3. Reject cloud endpoints unless Zach explicitly configures and approves a separate provider.
4. Keep prompts, task data, and model responses local by default.
5. Disable telemetry where supported; inspect each model/runtime's actual settings rather than assuming.
6. Preserve a human approval boundary before code changes, external publication, account actions, or hardware actuation.

## Black-swan migration and recovery

Use a rehearsed restore plan, not a single backup:
- **Inventory:** list service names, install locations, ports, model paths, scheduled tasks/services, config files, and data owners. Never export secrets into the inventory.
- **Immutable snapshot:** stop writers cleanly, create a timestamped backup, hash each file, and write a manifest containing relative path, byte size, SHA-256, and capture time.
- **Independent copies:** maintain at least three copies on two media types, with one encrypted offline copy. Keep encryption keys separately under Zach's custody.
- **Git recovery:** push reviewed source to the private/authorized remote; export branch refs and release evidence. Git is not a backup for model weights, databases, user data, or local-only configuration.
- **Restore order:** Windows base → runtime dependencies → local models → service configs → data → services → health probes → regression tests.
- **Validation:** restore to an isolated directory or spare machine first; compare hashes, run service checks, run tests, and verify a sample local inference.
- **Rollback:** retain the last known-good snapshot until the restored system passes the full acceptance checklist.
- **Incident mode:** disable runner service, revoke its repository registration, stop local MCP listeners, disconnect optional network links, preserve logs, and restore from the last verified snapshot.

No migration or destructive operation is authorized by this document.

## Acceptance gates

- [ ] Zach confirms this exact ZDH machine and service inventory.
- [ ] Each endpoint/path is confirmed from local configuration or a local health response.
- [ ] Runner is repository-scoped, least privilege, and manually started.
- [ ] Workflow has fixed operations only; no untrusted PR execution.
- [ ] Loopback probes reject non-loopback destinations and redirects.
- [ ] Ollama local-only inference works with hosted fallback disabled.
- [ ] Backup manifest hashes verify and a restore drill succeeds.
- [ ] Zach approves each collaborator identity and exact access tier.
- [ ] Tests and CI pass; independent review completed.
