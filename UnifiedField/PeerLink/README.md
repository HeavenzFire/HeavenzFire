# HeavenzFire PeerLink v0.1

PeerLink connects a Unified Field control node to one or more compute nodes without requiring Tailscale, a hosted model provider, or inbound ports on the compute node.

## Components

- `peerlink-hub.cjs`: authenticated coordinator, peer registry, leased task queue, and append-only JSONL event journal, checksummed recovery snapshots, and safe compaction.
- `peerlink-agent.cjs`: outbound-only worker. It registers, polls for supported tasks, calls its local OpenAI-compatible inference endpoint, and returns results.
- `peerlink-protocol.cjs`: protocol validation, bounded request parsing, and authentication helpers.
- `peerlink.cjs`: CLI entrypoint for hub and agent modes.
- `peerlink.test.cjs`: local integration and recovery tests.

Node.js 18+; no npm dependencies.

## HeavenzFire workstation MCP

The separate heavenzfire-mcp.cjs service exposes an authenticated workstation MCP with 22 bounded tools: five core workstation operations, three web/browser operations, twelve read-only diagnostics, and two runtime-integrity operations (integrity_status, integrity_verify). The five core operations are heavenzfire_status, list_files, read_file, write_file, and run_command (run_command is disabled unless the local launcher is explicitly started with -EnableShell).

The current MCP bridge does not expose the broader directory-inspection/search helpers or Browser Platform controls. The Browser Platform is a separate service and must not be described as wired into this MCP until its bounded adapters and tests are present.

The launcher stores its primary workstation bearer in a Windows DPAPI-protected file under `%LOCALAPPDATA%\\HeavenzFire\\state`. Its verifier is SHA-256 computed with .NET `SHA256`; it accepts legacy `mcp-token.sha256` or current `mcp-token.verifier` and refuses conflicting verifier files. `Initialize-HeavenzFire-MCPKey.ps1` validates an existing DPAPI credential without rotating it and can migrate a missing verifier. Creating a first credential requires the separate explicit `-InitializeNewCredential` switch; an existing verifier without its DPAPI credential is never replaced. The bearer itself is not passed to the Node server; only its hash is passed. OAuth access and refresh grants are retained across MCP restarts in `mcp-oauth-state.json` in that same per-user state directory. This OAuth file contains only SHA-256 token hashes and expiry timestamps, never bearer or refresh-token plaintext. Refresh-token rotation is persisted atomically; expired grants are pruned, and malformed or linked state files prevent startup rather than silently discarding approvals. The launcher passes the state directory explicitly to the server.

### Runtime integrity and tamper evidence

The MCP initializes an authenticated append-only runtime event chain in the per-user state directory, outside the repository. First-time enrollment requires the separate explicit -InitializeIntegrity switch; it must not be used to repair an existing installation. -RebaselineIntegrity only appends a new runtime-source baseline to an already authenticated chain and must never create a missing chain or anchor. For a one-file recovery, use -RecoverIntegrity only after the DPAPI credential and verifier have passed local validation. If both chain and anchor are missing, or the surviving evidence cannot authenticate, startup fails closed and requires restoration from an independently authenticated backup. A missing chain is reconstructed only from a surviving HMAC-authenticated anchor checkpoint at its existing sequence and head hash; the anchor file is preserved byte-for-byte. A missing anchor is reconstructed only after every surviving chain record authenticates. Both files missing, an invalid surviving anchor, or any authentication mismatch fails closed. If chain history was lost, pair recovery can be followed by an explicitly requested -RebaselineIntegrity to enroll the current runtime baseline; neither switch silently initializes or overwrites the anchor. A valid existing anchor is not rewritten during verification. Each event carries a monotonic sequence, timestamp, previous-record SHA-256, record SHA-256, and HMAC. A separately authenticated anchor records the latest sequence and head hash. The HMAC key is derived in memory from the SHA-256 owner-credential hash; the bearer plaintext is not written to the ledger.

Every authorized MCP request and tool invocation is recorded without tool arguments, file contents, command output, or bearer values. The public health response exposes only the verified sequence and chain head. The integrity_status and integrity_verify tools return the current verified head. A malformed record, altered payload, wrong key, missing chain/anchor pair, or rollback causes the authenticated service boundary to fail closed.

At startup, the runtime also compares hashes of its MCP entrypoint, integrity module, launcher, credential helper, and watchdog/installer scripts against an HMAC-authenticated baseline in the same protected state directory. The baseline includes the Git branch and HEAD. Normal startup refuses a missing or mismatched baseline. After reviewing and version-controlling an intentional runtime change, explicitly enroll the new baseline using the local launcher switch -RebaselineIntegrity; do not use that switch for routine restarts. Use -RecoverIntegrity only for authenticated one-file recovery after DPAPI/verifier validation. The watchdog task is reflected in MCP health as `supervised` or `unavailable`.

This protects against offline modification of the chain and accidental or unauthorized runtime-file drift when the owner credential remains protected. It does not defend against compromise of the logged-in Windows account, an administrator who can execute as that account, or a malicious change that is deliberately re-enrolled by the owner. Keep an independent backup of the state directory and compare its signed chain head from a separate trusted environment for stronger rollback resistance.

The workstation MCP defaults to the repository root. Writes require a checked-out Git branch other than main/master; .git and credential/key/token/DPAPI files are blocked. PowerShell is disabled unless the local launcher is explicitly started with -EnableShell. The default MCP launcher starts loopback only; -ExposeTunnel is an explicit, optional third-party Cloudflare relay for remote MCP clients.

A separately authorized application root can be added with the launcher's -HumanForgeRoot parameter. It is restricted to the exact Human Forge application directory and is addressed using the @human-forge/ path prefix (for example, @human-forge/src). The scope does not include the user's profile or sibling projects. Extra-root writes are accepted only when that root resolves inside a Git worktree on hardbake/local-orchestrator-dots; traversal and symlink escapes remain blocked. -Restart restarts only the verified Node process running this exact MCP entrypoint so the new scope takes effect. Do not use -FullProfile for this workflow.

When the local shell is available, run `powershell -NoProfile -File .\\UnifiedField\\PeerLink\\Reconcile-HardbakeBranch.ps1` from the repository root to reconcile local and GitHub history. The script operates only on `hardbake/local-orchestrator-dots`, fetches that exact remote branch, and refuses staged or unrelated tracked changes. It only restores a changed tracked file when its content hash exactly matches the fetched branch, never touches untracked files, merges without force, pushes only the hardbake branch, and verifies that local and remote HEADs match. Conflicts abort the attempted merge.

## Branch validation evidence

Historical validation snapshot on the hardbake development branch at commit `cc7de638ab1de3864b6e4bd85b9f9321be837b67`:
- MCP scope and OAuth restart regression suite: 15/15 passed.
- PeerLink hub/agent suite: 39/39 passed.
- LocalOrchestrator suite: 60/60 passed.
- Sixteen-role scheduler suite: 35/35 passed.

These results are historical and do not validate the current feature branch. The last independently inspected pre-repair CI at PR #435 head `88320112ca31a56e3379e22ce7ce00a0879b3711` showed six failing LocalOrchestrator tests and a queued PeerLink test job. The feature-branch repairs that followed have not yet received a new CI result through the available GitHub connection, and no local Windows PowerShell or runtime test has been executed. The Windows PowerShell parser acceptance of `Reconcile-HardbakeBranch.ps1` is also historical; it does not establish that the current MCP launcher parses or starts.

These are separate test suites and runs; none establish that the workstation has multiple live inference peers or that the Human Forge app is launched.

Do not expose either local workstation port directly to the public internet.
## Separate Browser Platform

The standalone Browser Platform remains available through its own loopback HTTP and Streamable HTTP MCP service. It is not currently proxied by the workstation MCP bridge and its browser tools are not advertised by heavenzfire-mcp.cjs. For local Windows installation, direct MCP connection details, and self-hosted online deployment, see the [Browser Platform README](../BrowserPlatform/README.md). The local service defaults to 127.0.0.1:18889; connect to its own /mcp endpoint from the same machine.
## Network modes

### Loopback development

On the ARM32 control node, generate a bootstrap secret and launch the hub:

```sh
export HF_PEERLINK_TOKEN="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")"
node UnifiedField/PeerLink/peerlink.cjs hub
```

Default listener: `127.0.0.1:18990`. Keep the bootstrap secret in a protected local environment; do not commit it or paste it into chat.

### Local network

For direct LAN access, configure a TLS key and certificate and bind the hub to the intended private interface:

```sh
export HF_PEERLINK_HOST="192.168.1.20"
export HF_PEERLINK_TLS_KEY="/secure/path/peerlink.key"
export HF_PEERLINK_TLS_CERT="/secure/path/peerlink.crt"
node UnifiedField/PeerLink/peerlink.cjs hub
```

Use the actual private address of the control node. Restrict the host firewall to the intended private subnet. PeerLink refuses non-loopback plaintext binds.

### Remote networks

The compute node initiates all connections outbound to the hub. Publish the loopback hub behind a trusted HTTPS reverse proxy (or run the native TLS server) and give the worker the public HTTPS origin. The reverse proxy should forward only PeerLink routes to the loopback hub. Do not forward the hub's HTTP listener directly to the internet.

On the ARM64 compute node:

```sh
export HF_PEERLINK_HUB_URL="https://peerlink.example.net/"
export HF_PEERLINK_TOKEN="<same-secret-from-secure-local-secret-store>"
export HF_PEERLINK_PEER_ID="heavenzfire-arm64"
export HF_PEERLINK_INFERENCE_URL="http://127.0.0.1:11800"
node UnifiedField/PeerLink/peerlink.cjs agent
```

The agent requires HTTPS for non-loopback hub URLs. Its inference endpoint is restricted to loopback so prompts are sent only to a runtime on the compute node itself. No inbound port or remote shell is required on the worker.

**Important:** PeerLink supplies the authenticated application transport, not public hosting or NAT traversal. Remote operation still requires a reachable HTTPS hub URL, DNS, valid TLS, and a configured reverse proxy or native TLS listener.

## Configuration

Hub:
- `HF_PEERLINK_TOKEN`: shared bootstrap secret, minimum 32 characters.
- `HF_PEERLINK_HOST`: default `127.0.0.1`.
- `HF_PEERLINK_PORT`: default `18990`.
- `HF_PEERLINK_JOURNAL`: append-only JSONL event path; default `state/peerlink-events.jsonl`.
- `HF_PEERLINK_SNAPSHOT`: optional snapshot path; default is the journal path plus `.snapshot.json`.
- `HF_PEERLINK_TLS_KEY` and `HF_PEERLINK_TLS_CERT`: optional native TLS key and certificate; both are required together.

Agent:
- `HF_PEERLINK_HUB_URL`: hub origin; HTTPS required except loopback.
- `HF_PEERLINK_TOKEN`: same bootstrap secret, supplied through a protected local environment or secret-file loader.
- `HF_PEERLINK_PEER_ID`: stable peer ID; default `heavenzfire-arm64`.
- `HF_PEERLINK_INFERENCE_URL`: local OpenAI-compatible inference origin; default `http://127.0.0.1:11800`.
- `HF_PEERLINK_MODEL`: fallback model ID.

## Unified Field orchestrator integration

The existing 16-role LocalOrchestrator can dispatch each specialist request through PeerLink instead of directly calling a provider. On the ARM32 control node, start the PeerLink hub and configure the orchestrator in the same protected shell environment:

```sh
export HF_PEERLINK_TOKEN="<same 32+ character secret used by the worker>"
export HF_PEERLINK_URL="http://127.0.0.1:18990"
export HF_PEERLINK_MODEL="your-remote-model-id"
export HF_ORCHESTRATOR_PROVIDER="peerlink"
node UnifiedField/LocalOrchestrator/orchestrator.cjs
```

The orchestrator remains loopback-bound on port 18797. Each of its 16 specialist role calls becomes a bounded PeerLink inference task; the remote worker polls and executes tasks against its own loopback inference runtime. The orchestrator still requires explicit task approval before dispatch. Configure the worker's model ID to match the model installed on the compute node. The hub's task queue serializes work naturally when only one worker is connected.

The API gateway at port 18796 is not required for this PeerLink path: PeerLink is the authenticated transport from the orchestrator to the remote worker's local inference adapter.

## Protocol v1

1. Controller submits only `inference.chat` tasks with an idempotency key.
2. Agent registers with protocol version, peer ID, capability list, and a random client nonce.
3. Hub echoes the nonce and issues a per-peer session bearer.
4. Agent polls outbound and receives a leased task only when it advertises the matching capability.
5. Agent sends the prompt to its local inference endpoint and posts a bounded result.
6. Hub persists queue, claim, and result events before acknowledging mutations. Expired leases are requeued; in-progress leases are requeued on restart. Heartbeats extend active leases during long generations.

Task messages are bounded (32 messages, 24,000 combined characters, 2,048 output tokens). The only task type is `inference.chat`. Shell, filesystem, browser, and privileged execution are not implemented.

## Durable recovery snapshots

The hub writes each task-state mutation to the append-only JSONL journal and fsyncs the record before acknowledging the mutation. Journal records carry monotonically increasing sequence numbers.

A controller can request a snapshot with an authenticated POST to `/v1/admin/snapshot` using the controller bootstrap bearer token. The hub writes a versioned state snapshot to a unique temporary file, fsyncs the file, and renames it into place. On POSIX systems it also fsyncs the containing directory; Windows directory-entry durability follows the filesystem and OS guarantees. The snapshot contains the task state and idempotency map reconstruction data and includes a SHA-256 integrity checksum. Only after the snapshot is committed does the hub compact journal records covered by that snapshot.

Recovery validates the snapshot schema and checksum before using it, then replays only journal records with sequence numbers newer than the snapshot. Interrupted leases are normalized back to queued work. A malformed snapshot, checksum mismatch, malformed journal record, or sequence gap causes startup to fail closed rather than silently discard state. If compaction fails after the snapshot is committed, the old journal remains safe to replay; a later snapshot request can retry compaction.

The `/health` response exposes `snapshot_sequence` and `snapshot_present` alongside active journal event and byte counts. Snapshot creation is explicit; it is not automatically scheduled. The snapshot file and journal must both be included in backups and restored as a pair. The default puts them in the same state directory; if custom paths are used, protect and back up both locations. Temporary files left by an interrupted write are ignored and are not automatically deleted.

For a loopback hub, an operator can create a snapshot and inspect the resulting counters with:

\`\`\`sh
curl --fail --silent --show-error -X POST \\
  -H "Authorization: Bearer $HF_PEERLINK_TOKEN" \\
  http://127.0.0.1:18990/v1/admin/snapshot
curl --fail --silent --show-error http://127.0.0.1:18990/health
\`\`\`

Do not expose the controller bearer token in command history on shared systems; use a protected environment or secret-injection mechanism.

## Verification

```sh
node --test UnifiedField/PeerLink/peerlink.test.cjs
```

The tests use loopback HTTP and a mocked inference runtime. They verify protocol behavior, lease lifecycle, snapshot integrity, interrupted-lease recovery, and compaction failure recovery, not a real ARM64 device, LAN TLS setup, public DNS, reverse-proxy configuration, or real model generation. The dedicated GitHub Actions workflow performs syntax checks and runs this test file on pull requests.

## v0.1 limitations

- Peer sessions are held in memory and must register again after restart; task state is reconstructed from the checksummed snapshot plus any newer journal events.
- Peer sessions must register again after hub restart.
- A single bootstrap secret is shared between controller and worker; rotate it through the local secret-management process.
- Remote deployment requires an HTTPS endpoint that the worker can reach. PeerLink does not provide public hosting, DNS, certificates, or NAT traversal.
- Semantic quality of model responses is not certified by transport completion.
- Privileged operations remain outside the protocol and require the Unified Field approval verifier.

## Security limits and peer identity

- Peer IDs are unique for the lifetime of a running hub. A second registration using an already-registered ID receives HTTP 409 peer_id_already_registered; it cannot replace the first session. Assign a new peer ID when starting a second worker. After a hub restart, workers register again and receive new session tokens.
- Successful inference results are limited to 48 KiB of UTF-8 JSON serialization. Larger result submissions receive HTTP 413 result_payload_too_large; the task lease remains unresolved and can expire back to the queue.
- Native TLS configuration requires both a non-empty private key and certificate. Non-loopback listeners continue to require TLS.
- Request JSON is decoded only after all received byte buffers have been assembled, preserving UTF-8 characters split across network chunks.
- The PeerLink CI fetches the public repository revision without recursive submodule handling. This avoids relying on the repository's currently incomplete planetary-mesh-global submodule mapping.
