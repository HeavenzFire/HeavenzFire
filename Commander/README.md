# HeavenzFire Commander (W4-9)

Local desktop workflow for the HeavenzFire repository. This is a loopback control plane, not a hosted service and not a GPT-instance launcher.

## Start

Requires Node.js 20+. From the repository root:

```powershell
node .\Commander\server.cjs
```

Open `http://127.0.0.1:8765/`. The server prints a one-process pairing token to the terminal; the local UI retrieves it from the same loopback origin. Keep the terminal private. To avoid a port conflict, use `$env:HF_COMMANDER_PORT=18796` before starting. **The server fails closed if the configured port is occupied; it never terminates or replaces the existing listener.** The repository's InferenceFabric README explicitly records an existing research listener on port 8765 (PID 4 returned HTTP 401 in that documented check). Therefore the requested default port is currently a known conflict: do not terminate or bypass that listener. Either move the research service under an approved change or run Commander on a different free loopback port (for example 18796) until port ownership is resolved.

## Features

- Worker snapshot: existing `UnifiedField/LocalOrchestrator/worker-lease-registry.cjs` is the authoritative lease/task view.
- Worker process spawn: only repository-local `.cjs` scripts explicitly listed in `Commander/workers.json`; no user-supplied command, arguments, shell, or arbitrary environment.
- Approval queue: request, approve, or reject; approval is a human decision record only. It does not merge, publish, deploy, or change a Git ref.
- Evidence ledger: local append-only JSONL with SHA-256 previous-event chaining and a read-only verifier.
- Browser UI is served only from the loopback origin. No analytics, remote calls, cloud services, or page injection.

## Chrome / extension workflow

Use the existing least-privilege Manifest V3 extension in `UnifiedField/BrowserBridge/extension` for user-gesture-scoped tab inspection. Keep its BrowserBridge endpoint separate (18795). Commander does not request broad host permissions and does not inject into arbitrary tabs. Chrome Workspace/Overrides remain user-confirmed in native DevTools.

## Security boundary

- Binds to `127.0.0.1` only; Host and Origin checks; random per-process bearer token; no wildcard CORS; bounded JSON request bodies; no-store responses.
- Worker spawning uses `spawn(process.execPath, [allowlistedScript])`, `shell:false`, a repository-contained path, and a minimal environment.
- Never put secrets in worker specs, approvals, or ledger details. Protect the user profile and terminal session.
- This UI is not a security boundary against malware already running as the same Windows user. It does not expose the machine to LAN clients.
- The ledger is tamper-evident, not digitally signed or externally anchored. Hash chaining alone cannot prove who authored an event.
- No merge endpoint exists. Required sequence: an available, independently assigned verifier reviews the evidence; deterministic consensus and safeguarding requirements remain mandatory; Zach retains explicit owner authority for authorization and resolution; a separately authorized maintainer performs any merge. Zachary Dakota Hulse’s digital mirror is distinct from the legacy Muse avatar identity/prompts and local Muse workflow persona. It may provide strategic advice, continuity, creative direction, or optional advisory review, but is never a required verifier, approver, dispatcher, execution prerequisite, evidence collector, or signoff gate. The legacy Muse persona remains a separate optional creative advisor. Mirror absence or timeout cannot block authorized work. This worker never merges to `main`.

## Configuration

Create `Commander/workers.json` as a JSON array of fixed worker specs, for example:

```json
[
  { "id": "worker-health", "script": "Commander/workers/health-worker.cjs" }
]
```

Only trusted code reviewed into the repository should be added. The initial configuration is intentionally empty.

## Current limitations

- This implementation supervises configured local Node scripts; it does not create remote GPT sessions, manage GitHub Actions, control Chrome internals, or claim persistent execution after shutdown.
- Chrome integration is through the existing extension / DevTools panel. Commander currently provides the approval queue and local process / lease snapshots, not a Chrome remote-debugging bypass.
- Port 8765 can already be occupied by a research listener. The server refuses to take over an occupied port; use a verified free loopback port if necessary.
