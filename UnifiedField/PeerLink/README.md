# HeavenzFire PeerLink v0.1

PeerLink connects a Unified Field control node to one or more compute nodes without requiring Tailscale, a hosted model provider, or inbound ports on the compute node.

## Components

- `peerlink-hub.cjs`: authenticated coordinator, peer registry, leased task queue, and append-only JSONL event journal.
- `peerlink-agent.cjs`: outbound-only worker. It registers, polls for supported tasks, calls its local OpenAI-compatible inference endpoint, and returns results.
- `peerlink-protocol.cjs`: protocol validation, bounded request parsing, and authentication helpers.
- `peerlink.cjs`: CLI entrypoint for hub and agent modes.
- `peerlink.test.cjs`: local integration and recovery tests.

Node.js 18+; no npm dependencies.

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

## Protocol v2

1. Controller submits only `inference.chat` tasks with an idempotency key.
2. Agent registers with protocol version, peer ID, capability list, bounded resource telemetry, and a random client nonce.
3. Hub echoes the nonce and issues a per-peer session bearer.
4. Agent polls outbound and receives a leased task only when it advertises the matching capability.
5. Agent sends the prompt to its local inference endpoint and posts a bounded result.
6. Hub persists queue, claim, and result events before acknowledging mutations. Expired leases are requeued; in-progress leases are requeued on restart. Heartbeats extend active leases during long generations.

Task messages are bounded (32 messages, 24,000 combined characters, 2,048 output tokens). The only task type is `inference.chat`. Shell, filesystem, browser, and privileged execution are not implemented.

## Verification

```sh
node --test UnifiedField/PeerLink/peerlink.test.cjs
```

The tests use loopback HTTP and a mocked inference runtime. They verify protocol behavior and task lifecycle, not a real ARM64 device, LAN TLS setup, public DNS, reverse-proxy configuration, or real model generation. The dedicated GitHub Actions workflow performs syntax checks and runs this test file on pull requests.

## v0.1 limitations

- Peer and task status is held in memory; task events are journaled and queued work recovers after restart.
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


## Distributed coordination and fenced leases (PeerLink protocol v2)

PeerLink remains the node registry and task-lease authority; this layer extends that existing coordinator rather than creating a second broker.

- Nodes register stable peer IDs, supported capabilities, and bounded resource telemetry (CPU count, total/available memory, backend slots, and active workers).
- Controllers can inspect the live in-memory registry at authenticated `GET /v1/admin/nodes`. The public `/health` view exposes only non-secret registry fields.
- Every task claim receives a monotonically increasing per-task `fence_token`. The claim event is fsynced before ownership changes are exposed.
- A result must present the exact current fencing token. A previous worker may finish computation after lease expiry, but its stale token cannot commit the result after another worker has claimed the task.
- The worker uses the shared local capacity governor before polling and releases its reservation in a `finally` block. The coordinator's resource inventory is advisory; each worker's local governor remains the final admission authority.
- Resource claims are self-reported telemetry, not trusted attestation. They must not be used as authorization or as proof of hardware capability.
- Protocol v2 is intentionally incompatible with v1 result submissions because v1 has no fencing token. Upgrade the hub and agents together.

This remains a single-coordinator design. Peer sessions and resource advertisements are in-memory and must register again after coordinator restart; durable task state is recovered from the task journal. No multi-coordinator consensus, cross-process reservation, production network-partition test, or Android-device validation is claimed.


## Two-node failure-injection harness

Run the deterministic two-node recovery test with:

```powershell
node --test UnifiedField/PeerLink/peerlink.failure-injection.test.cjs
```

The harness starts a real local PeerLink HTTP coordinator and registers two distinct worker identities. It queues one task, lets node A claim it, simulates node A disconnecting by withholding heartbeats while advancing an injected clock beyond the lease and online windows, then lets node B reclaim the task. It verifies that node A's stale completion is rejected, node B's current fencing token commits exactly once, duplicate completion is rejected, and the node inventory reports A offline and B online.

This is deterministic process-level failure injection against the real hub implementation. It does not simulate packet loss at the TCP layer, machine power loss, cross-host clock skew, Android hardware, or multi-coordinator consensus.


## Hard coordinator process-crash recovery test

Run the process-level recovery harness with:

```powershell
node --test UnifiedField/PeerLink/peerlink.process-crash-recovery.test.cjs
```

The harness starts the actual PeerLink coordinator in a separate Node.js child process, registers a worker, queues a task, and records its first lease. It then forcibly terminates the coordinator process without calling the hub's close method and starts a replacement process against the same journal file. It verifies that the interrupted task is recovered as queued, the old peer session is rejected, idempotency survives restart, the re-registered worker receives the next fencing token, and only the replacement session can commit the result once.

This is a hard local coordinator-process termination/restart test with a persistent local journal. It is not a machine power-loss test, storage-device failure test, cross-host network partition, multi-coordinator failover, or proof of filesystem durability under every operating system and storage stack. It uses loopback HTTP and a test-only credential.


## TCP response-loss / ambiguous-claim failure injection

Run the real TCP interruption harness with:

```sh
node --test UnifiedField/PeerLink/peerlink.transport-interruption.test.cjs
```

The harness places a raw TCP proxy between a worker and the local HTTP coordinator. It forwards a poll request to the real hub, then drops the TCP connection when the hub sends its response. Because the hub persists the claim before responding, the server has leased the task even though the worker never receives the response or fencing token. A second worker is verified to receive no task before lease expiry, then reclaim it after expiry with fencing token 2. The first worker's stale completion is rejected and the second worker completes the task.

This is a controlled loopback TCP response-loss test with an injected clock. It tests the ambiguous-outcome boundary between durable server-side commit and client-side acknowledgement; it is not a WAN partition, packet-loss distribution study, cross-host test, or production RTO measurement.


## Multi-worker repeated coordinator restart harness

Run:

```sh
node --test UnifiedField/PeerLink/peerlink.multiworker-restart-cycles.test.cjs
```

This harness starts the real PeerLink coordinator in a separate OS process, assigns two independent tasks to two distinct workers, and force-terminates the coordinator twice while both tasks are leased. After each restart it verifies both tasks replay as queued, old in-memory sessions are rejected, fresh worker sessions can reclaim the original tasks, and each task's fencing token advances monotonically from 1 to 2 to 3. It then proves a current session cannot submit a prior-cycle fencing token and accepts completion only with the current token.

The test emits elapsed observations from initial process startup through each recovery claim. These are CI-run observations for this local test harness, not an availability SLO, production recovery-time objective, or cross-machine benchmark. The test does not establish multi-coordinator consensus, storage-device power-loss guarantees, or WAN partition behavior.


## Process-isolated worker TCP partition harness

Run:

```sh
node --test UnifiedField/PeerLink/peerlink.process-isolated-partition.test.cjs
```

This harness runs the coordinator and two workers as three independent Node OS processes. Worker A reaches the coordinator through a controlled raw TCP proxy; worker B connects directly. After A claims a task, the proxy cuts both directions of A's TCP path while B remains connected. A's heartbeat fails, its lease expires, and B claims the task with the next fencing token. After the proxy is healed, A's stale result is rejected and B's current result is accepted.

The test measures the lease-recovery interval in this CI run. It is a process-isolated loopback partition simulation, not a test across physical machines, routers, cloud regions, or a WAN. It does not prove multi-coordinator consensus or storage power-loss durability.


## Health endpoint disclosure boundary

The unauthenticated `/health` route reports aggregate service health and queue/lease counts only. Per-node identifiers, capabilities, and resource advertisements are available through the controller-authenticated `/v1/admin/nodes` endpoint.


## FIFO dispatch hot path

The coordinator uses a moving head index over the FIFO task array. A successful claim advances the head only after its `task_claimed` event has been appended and fsynced; a failed journal append therefore leaves the task eligible for retry. Consumed prefixes are compacted occasionally, making queue removal amortized O(1) rather than mapping, searching, and splicing the full queue on every claim. Lease-expired tasks are appended at the tail, preserving the existing retry order.

The current protocol allowlist accepts only `inference.chat`. If additional task types are introduced, replace this single FIFO with per-type queues before enabling mixed-capability dispatch.


## Peer session authentication index

Peer sessions are indexed by their random session token in an in-memory map, so authenticated worker requests resolve the owning peer directly instead of scanning every registered peer. The token is still checked with a timing-safe byte comparison after lookup. The index is intentionally process-local and is rebuilt by fresh peer registrations after hub restart; it does not persist credentials.


## Indexed lease management

The hub maintains process-local derived indexes for active leases: a per-peer task set for heartbeat extension and a min-heap for expiry scheduling. Lease claim, expiry, and result transitions still append and fsync their journal event before mutating in-memory ownership. Stale heap snapshots are ignored by checking the current task owner, deadline, and fencing token; periodic heap compaction bounds stale entries. An incrementally maintained active-lease counter keeps the compaction threshold check O(1); the full peer-set traversal occurs only when rebuilding the heap. The indexes are rebuilt naturally from live claims and are not persisted. They do not contain credentials or change the protocol.

This reduces heartbeat iteration to the authenticated peer's active leases and schedules expiration from the earliest deadline rather than scanning the complete task map. This is an algorithmic complexity change, not a measured throughput or latency claim; representative benchmarks are still required before quantifying performance.


## Lease algorithm benchmark

Run the reproducible in-process comparison between the former full-task scan and the indexed peer-set/min-heap algorithm:

```sh
node UnifiedField/PeerLink/peerlink-lease-benchmark.cjs
```

Optional controls:

- `--tasks=1000,5000,10000`
- `--peers=8,32`
- `--rounds=10` (measured rounds after two warmups)
- `--burst=150` (heartbeats per measured round; long bursts exercise stale-entry compaction)

The benchmark validates exact equality of final task status, owner, lease deadline, and fencing token after each paired run. It reports median and p95 time per heartbeat and the median ratio between the scan and indexed algorithms. GitHub Actions runs a bounded benchmark workload and records its JSON output in the job log; results are environment-specific and informational, with no pass/fail speed threshold.

**Evidence boundary:** this is an in-process algorithm microbenchmark. It excludes HTTP, JSON parsing, journal writes/fsync, network transport, and model inference. It does not establish end-to-end throughput, production latency, or physical-device performance. Compare results only when runtime, host, workload parameters, and commit are recorded.


## HTTP and journal coordinator load harness

Run a bounded end-to-end coordinator workload:

```sh
node UnifiedField/PeerLink/peerlink-hub-load-benchmark.cjs --tasks=250 --peers=8 --rounds=3
```

The harness starts a fresh real PeerLink hub for each round, registers independent workers, enqueues synthetic tasks, claims work over loopback HTTP, heartbeats while leases are active, commits results, and reads every final task back from the coordinator. The append-only JSONL journal uses the same append and fsync path as normal hub operations.

Output includes registration, enqueue, claim, heartbeat, and result latency distributions; tasks per second; journal bytes; heap delta; runtime/host metadata; and final-state invariants. After each measured round, it reconstructs the coordinator from the journal and verifies all terminal records, creates a checksummed snapshot, measures snapshot latency and size, confirms the journal compacts to zero bytes, then reconstructs again from the snapshot and verifies all records a second time. Task lookups are bounded in batches of 128 so the verification phase does not create an unbounded request fan-out. It intentionally uses synthetic completions and does not call a model provider.

This is a local coordinator-plus-journal load measurement. It is not a cross-host, Android, WAN, inference-throughput, or production capacity benchmark. Replay and snapshot timings are local filesystem/runner-specific and are not machine-crash or storage durability guarantees. The benchmark configures terminal retention to the workload size so it can verify every synthetic record through both recovery paths. It does not benchmark production retention sizing. Results are informational and must be compared only with the same runtime, host class, workload, and revision.


## Durable recovery snapshots

The controller can request a checksummed state snapshot with authenticated `POST /v1/admin/snapshot`. The hub writes a versioned snapshot to a unique temporary file, fsyncs it, atomically renames it into place, and then compacts journal events covered by that snapshot. On POSIX systems the containing directory is fsynced after rename; Windows directory-entry durability remains subject to the filesystem and operating-system guarantees.

Startup validates the snapshot SHA-256 checksum and schema, then replays only contiguous journal sequence numbers newer than the snapshot. In-flight leases are normalized to queued work while preserving their fencing token. Corrupt snapshots, malformed journal records, and sequence gaps fail closed. If compaction fails after snapshot commit, the snapshot and original journal remain recoverable together. Back up the snapshot and journal as a pair; snapshot creation is explicit and is not automatically scheduled.

The unauthenticated health response exposes aggregate snapshot sequence, journal event/byte counts, snapshot presence, and recovery duration. The snapshot endpoint requires the controller bootstrap bearer token; worker sessions are denied.

## Bounded terminal-task retention

The hub applies a durable retention policy to terminal task records (`COMPLETED` and `FAILED`). Queued and leased tasks are never eligible for pruning.

Configuration is supplied to `createPeerLinkHub` through the `retention` option:

```js
createPeerLinkHub({
  retention: {
    terminalTtlMs: 7 * 24 * 60 * 60 * 1000,
    maxTerminalTasks: 1000
  }
});
```

The same values can be supplied with `HF_PEERLINK_TERMINAL_TTL_MS` and `HF_PEERLINK_MAX_TERMINAL_TASKS`. Defaults are seven days and 1,000 terminal tasks. TTL is limited to 1 ms through 365 days; the terminal-task cap is limited to 1 through 5,000.

A min-heap indexes terminal completion times. Expired records and the oldest records above the capacity cap are pruned oldest-first. Sweeps run during startup, after a task completes, and before accepting a new task. A controller can request an immediate sweep with authenticated `POST /v1/admin/retention/sweep`; peer sessions are not authorized.

Pruning appends and fsyncs a `task_pruned` journal event before deleting the task and its idempotency mapping from memory. Replay applies the same deletion. Snapshot format version 2 persists the cumulative prune count and remains compatible with version 1 snapshots. A task's idempotency key remains protected while its task is retained. After pruning, that key may be reused, so callers must keep their retry horizon within the configured retention window. Pruned task results are no longer queryable from the hub.

Retention bounds the in-memory task and idempotency indexes, not the append-only journal by itself. Continue taking durable snapshots to compact the journal, and back up the snapshot and journal as a pair. The policy does not automatically archive or export pruned task results.

## Automatic snapshot and journal-compaction policy

The hub enforces journal compaction before the next durable append after either configured threshold is reached. Defaults are 1,000 journal events or 16 MiB of journal data, whichever is reached first. Configure with `createPeerLinkHub({ snapshotPolicy: { everyEvents: 1000, maxJournalBytes: 16 * 1024 * 1024 } })`, or use `HF_PEERLINK_SNAPSHOT_EVERY_EVENTS` and `HF_PEERLINK_SNAPSHOT_MAX_JOURNAL_BYTES`.

Each threshold accepts zero to disable that trigger; setting both to zero disables automatic compaction and leaves snapshots controller-triggered. The event threshold is limited to 1,000,000 and the byte threshold to 1 GiB.

Before a write that would extend an over-threshold journal, the hub commits a checksummed snapshot of the current in-memory state and compacts all journal events it covers. Only then is the pending event appended. This ordering is deliberate: a snapshot failure returns HTTP 503 for the pending state transition, leaves the existing durable state unchanged, and prevents unbounded journal growth from continuing silently. Clients may retry after the storage fault is resolved. If a snapshot was committed but journal compaction failed, the next append retries compaction against that committed snapshot instead of rewriting it.

Because the threshold is evaluated before the next append, the journal may exceed the configured byte threshold by at most one accepted event before the next write triggers compaction. The health response exposes both thresholds, automatic snapshot successes/failures, the last successful snapshot time, and the last error. Snapshots remain full retained-state images; terminal-task retention bounds the task index while queued/leased tasks remain protected.


## Verified rotating backups and restore drills

The controller can create a verified rotating recovery point with authenticated \`POST /v1/admin/backup\`. The hub first commits a fresh checksummed snapshot and compacts its covered journal prefix, then copies the snapshot and journal into a new backup directory. The default location is \`<journalPath>.backups\`; configure \`backup.directory\` or \`HF_PEERLINK_BACKUP_DIR\`. The default rotation retains five backups; configure \`backup.maxBackups\` or \`HF_PEERLINK_BACKUP_COUNT\` (1 through 100).

Each backup contains \`peerlink.snapshot.json\`, \`peerlink-events.jsonl\`, and \`manifest.json\`. The manifest records SHA-256 and byte length for both state files, plus the snapshot and last journal sequence. Verification checks both file hashes, the snapshot's own checksum/schema, and exact journal sequence continuity. Authenticated \`POST /v1/admin/backup/verify\` accepts a backup ID and verifies the corresponding retained backup. Worker sessions cannot create or verify backups.

A backup is a recovery pair. Never copy or restore only one of its state files. The backup utility also supports offline verification and restore:

\`\`\`sh
node UnifiedField/PeerLink/peerlink-backup.cjs verify <backup-directory>
node UnifiedField/PeerLink/peerlink-backup.cjs restore <backup-directory> <new-state-directory>
\`\`\`

Restore verifies the bundle before writing and creates a new state directory containing both files. It refuses to overwrite a non-empty directory or existing live state. Start a fresh hub using the restored \`peerlink.snapshot.json\` and \`peerlink-events.jsonl\` paths, then run the application-level recovery checks before directing workers to it.

Backups contain task payloads and results. Restrict filesystem access and protect backup storage with the host's encryption-at-rest and off-host backup controls. SHA-256 checksums detect accidental corruption; they do not authenticate a maliciously replaced manifest or provide encryption. For adversarial tamper resistance, store backups in an independently access-controlled immutable location and add a separately managed signing key.

**Durability boundary:** file contents are fsynced before publication; POSIX parent directories are fsynced where supported. Windows directory-entry durability and power-loss behavior still require validation on the target filesystem. Rotation is local to the configured backup directory; it is not an off-host disaster-recovery strategy.


## Authenticated backup manifests

Backups can carry a detached HMAC-SHA-256 signature over the complete manifest. The signing key is never written into the backup directory. Configure the key through the host environment variable `HF_PEERLINK_BACKUP_SIGNING_KEY` with at least 32 bytes of secret material and set `HF_PEERLINK_BACKUP_KEY_ID` to a stable key identifier. The controller uses the same configured key to verify signed bundles. The offline CLI reads these environment variables as well.

Set `HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE=1` to fail closed: backup creation is rejected unless a valid signing key is configured, and verification/restore rejects unsigned bundles. Without this policy, unsigned legacy backups remain verifiable by checksum only; signed bundles always require their matching external key. A key ID mismatch or signature mismatch rejects verification and restore.

Keep the key in a host secret store or protected environment injection mechanism, not in the repository, backup directory, or task payloads. Back up and rotate the key separately from the data. Loss of the signing key can make signed recovery points unverifiable; retain an independently controlled recovery keyring. HMAC is symmetric authentication: any verifier holding the key can also create signatures. Use a public-key signature design if independent verifiers must not be able to sign.

Example PowerShell configuration (set the secret in a protected deployment environment; do not paste it into source control):

```powershell
$env:HF_PEERLINK_BACKUP_KEY_ID = 'host-key-2026-01'
$env:HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE = '1'
# Inject HF_PEERLINK_BACKUP_SIGNING_KEY from the host's secret manager.
node .\UnifiedField\PeerLink\peerlink-backup.cjs verify 'C:\\PeerLinkBackups\\backup-...'
```
