# HeavenzFire Frankenstack Toolchain v0.1

## Objective

Combine specialist tools behind one governed control plane. This is an adapter architecture, not a claim that every SaaS service is already connected or running.

**HeavenzFire remains the authority.** External tools may research, propose, automate, generate assets, or execute narrowly scoped coding tasks. They do not independently approve their own output, merge code, deploy services, or change security policy.

## Component map

```text
                    HUMAN / APPROVAL GATE
                             |
                    HEAVENZFIRE QUANTUMLAB
              task IDs / logical ticks / budgets
                packet validation / UF-TCP
                             |
                 ADAPTER AND EVENT BOUNDARY
          +------------------+-------------------+
          |                  |                   |
        n8n               OpenCode             Ollama
   event routing       scoped coding        local inference
          |                  |                   |
          +------------------+-------------------+
                             |
          RESEARCH / KNOWLEDGE / CREATIVE SPECIALISTS
           NotebookLM | Napkin AI | Ideogram | Granola
                             |
                  PROPOSAL + EVIDENCE BUNDLE
                             |
             INDEPENDENT TESTS / ADVERSARIAL REVIEW
                             |
                 APPEND-ONLY PROVENANCE LEDGER
                             |
                  HUMAN-APPROVED RELEASE GATE
```

## Integration status

| Tool | Initial integration path | Status in this change |
|---|---|---|
| Ollama | Existing HeavenzFire AI gateway | Existing code; live health depends on host |
| n8n | Authenticated loopback webhook adapter | Planned |
| OpenCode | Scoped CLI adapter in isolated worktree | Planned |
| NotebookLM | User-approved source export/import | Discovered; no API assumed |
| Napkin AI | User-approved diagram export/import | Discovered; visual-only |
| Ideogram | Approved asset export/import | Discovered; asset-only |
| Granola | User-approved meeting-note/action import | Discovered; human-mediated |

The manifest at `frankenstack-toolchain.v1.json` is the machine-readable inventory and permission contract. A status of `discovered` or `planned` is not an installed, connected, or verified integration.

## Runtime boundaries

### n8n

- Receives only authenticated, schema-validated task events.
- May start approved workflows and report execution IDs/status.
- Must not become the source of truth for task identity, verifier decisions, or release status.
- Begin with loopback binding and a dedicated credential with minimal scope.
- Use idempotency keys to prevent duplicate workflow side effects.
- If scaled later, queue mode requires Redis and a supported persistent database; do not treat a single-process local setup as a distributed queue.

### OpenCode

- Launch through a HeavenzFire-owned adapter, never from arbitrary model-generated shell text.
- Use a disposable worktree or sandbox with repository path allowlisting.
- Permit read-only inspection first; branch-scoped writes only after task authorization.
- Capture the exact diff, tool/model version, command log, test output, and exit status.
- Run allowlisted tests independently after the coding agent exits.
- No merge, deployment, credential access, or unrestricted host shell permission.

### Ollama

- Reuse the existing `heavenzfire-ai-gateway.cjs` instead of creating a second inference path.
- The gateway defaults to loopback and supports the Ollama backend.
- Pin model identifiers for reproducible configuration; record model digest/version when available.
- Treat generated text as a proposal, not verified evidence.

### NotebookLM, Napkin AI, Ideogram, Granola

- Use only supported export/import or explicitly authorized connectors.
- Do not automate private browser sessions by scraping or bypassing access controls.
- NotebookLM source outputs require source attribution and review.
- Napkin diagrams are explanatory artifacts; architecture is defined by versioned source/configuration.
- Ideogram assets require license/provenance review and security scanning before use.
- Granola notes may contain sensitive meeting data; ingest only user-approved notes and extract proposed tasks, not automatic instructions.

## Shared task packet

Every adapter receives a normalized envelope. Illustrative shape:

```json
{
  "schema": "heavenzfire.packet.v1",
  "task_id": "task-example-0001",
  "packet_id": "packet-example-0001",
  "agent_id": "adapter-opencode",
  "run_id": "run-example-0001",
  "logical_tick": 1,
  "phase": "PROPOSE",
  "intent": "Implement a bounded change",
  "input_hashes": ["sha256:..."],
  "dependencies": [],
  "budget": { "tokens": 4000, "time_ms": 30000, "retries": 1 },
  "status": "PROPOSED",
  "provenance": {
    "tool": "opencode",
    "tool_version": "pinned-version",
    "adapter_version": "0.1.0",
    "prompt_version": "pinned-prompt"
  }
}
```

The packet is canonicalized and hashed by the coordinator. Adapters must not self-assign a later logical tick, alter the task ID, or mark their own output verified.

## First end-to-end workflow

1. A human creates or approves a task.
2. HeavenzFire validates its packet, policy, budget, and idempotency key.
3. n8n may route the event to the selected adapter.
4. OpenCode or an inference provider produces a proposal in an isolated scope.
5. HeavenzFire captures output hashes, diff, tool versions, and execution metadata.
6. Independent tests and a separate adversarial reviewer challenge the proposal.
7. UF-TCP returns ACCEPT, ABSTAIN, or REJECT from the required evidence.
8. Release remains HOLD until the human approval gate is satisfied.

Missing evidence, adapter timeouts, duplicate events, or verifier disagreement must fail closed. A successful tool invocation is not proof of a correct result.

## Rollout sequence

- **Phase 0 — Inventory:** establish tool versions, endpoints, auth methods, licensing, and data-handling constraints.
- **Phase 1 — Ollama:** validate the existing gateway against a local model; record health and model identity.
- **Phase 2 — n8n:** add authenticated task-ingress and status callbacks with replay/idempotency tests.
- **Phase 3 — OpenCode:** add a read-only adapter, then isolated branch-scoped patch proposals and independent test capture.
- **Phase 4 — Human-mediated tools:** add approved exports/imports for NotebookLM, Napkin AI, Ideogram, and Granola.
- **Phase 5 — Chaos testing:** test duplicate delivery, timeout, provider outage, malformed packets, stale ticks, missing evidence, and verifier disagreement.

## Acceptance criteria

- Invalid or stale packets are rejected.
- Duplicate task IDs and event deliveries do not duplicate side effects.
- Adapter credentials are least-privilege and never appear in logs or artifacts.
- Adapter network access is denied by default.
- OpenCode cannot write outside its scoped worktree.
- Tool output is never self-certified.
- Independent verification references the exact candidate commit and evidence digest.
- Replay produces the same task ordering and decision for the same canonical inputs.
- Adapter failure leaves the task recoverable and release on HOLD.
- No service is described as live until an actual health check proves it.

## Current limitations

This change adds the toolchain manifest, boundaries, and test coverage for the manifest. It does **not** install n8n or OpenCode, authenticate SaaS accounts, start local processes, pull model weights, or connect NotebookLM/Napkin/Ideogram/Granola. Those steps require the user's host, credentials, and explicit service authorization.
