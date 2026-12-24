# IOT-21 — Locks & Access (Zach-owned)

## Scope
A local access-control policy core and simulation adapters for Matter and Z-Wave lock integration. The current implementation is intentionally simulation-only. It does not discover devices, pair radios, hold credentials, connect to bridges, send protocol frames, or actuate a physical lock.

## Safety invariants
- Every device is explicitly allowlisted and assigned exactly one supported protocol.
- Only simulation adapters are accepted. Physical mode is rejected at initialization.
- Requests require an allowlisted local principal and a unique request ID.
- Every lock/unlock intent requires a one-shot human confirmation. Approval is consumed before awaiting the confirmation callback.
- Unknown/offline state blocks requests. No automatic unlock or automatic retry exists.
- On controller, network, or power loss, the subsystem makes no claim about the physical bolt position. Use the lock manufacturer's mechanical egress and emergency procedures; software must never impede required egress.
- Never connect this prototype to a live door, life-safety egress, fire panel, or emergency exit.
- Audit records are append-only JSONL with a SHA-256 hash chain. Startup fails closed on malformed, truncated, or tampered history. Protect the audit file and back it up; a hash chain is tamper-evident, not a signature or defense against an attacker rewriting the entire file and recomputing hashes.
- No telemetry, cloud relay, remote unlock, credential export, or facial recognition.

## Matter / Z-Wave adapter boundary
The adapter contract is deliberately narrow: `read()` returns a confirmed simulated state or null; `apply(action)` updates only a simulation state and returns `{ state, simulated: true }`. Future Matter and Z-Wave driver work requires a separate Zach-approved design, device-specific threat model, physical egress review, secure commissioning/key lifecycle, and hardware-in-the-loop verification. Do not replace the simulation adapter with a physical transport under this task.

## API
- `createSimulationAdapter({ id, protocol, mode: 'simulation', initialState })`
- `createLocksAccess({ mode: 'simulation', auditPath, devices, adapters, authorizedPrincipals, confirm })`
- `listDevices()`, `readState(deviceId)`, `request({ deviceId, action, principal, requestId })`, `confirm(approvalId)`, `verifyAudit()`, `close()`

## Test
From repository root:
```sh
node --test src/locks-access/locks-access.test.cjs
```
