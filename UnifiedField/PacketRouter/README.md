# HeavenzFire Packet Handoff Router v1

**Status:** feature-branch implementation; independent review and CI required.  
**Repository:** `HeavenzFire/HeavenzFire`  
**Protocol roles:** `heavenzfire.packet.v1` routing decision over the existing `heavenzfire.signed-packet.v1` envelope and `heavenzfire.event.v1` payload.

## Design

This router extends the Ed25519 packet foundation in `UnifiedField/QuantumLab/signed-packet-auth.cjs`. It does not redefine signing, canonicalization, key enrollment, replay protection, or sender sequencing.

- The outer signed packet authenticates sender identity, chain, epoch, sequence, payload and issue time.
- The payload contains one `heavenzfire.event.v1` event.
- The event declares event ID/type, source/destination agent IDs, correlation/causation IDs, evidence digest references and a structured body.
- A local route table allowlists event-type/destination pairs.
- The router returns a deterministic routing decision. It does **not** send network traffic, enqueue work, invoke agents, grant capabilities, or authorize execution.

## Fail-closed rules

- Signature, trust, chain, epoch, time-window, sequence, replay and fork checks run before routing.
- Event source must equal the signed packet sender.
- Source and destination must be members of the configured agent set.
- Evidence references must be SHA-256 digest identifiers; arbitrary paths and URLs are rejected.
- Unknown event types, unknown agents, malformed IDs, invalid times, malformed bodies and unlisted routes are rejected.
- Authenticated but policy-denied packets still consume their sender sequence. Send a new signed packet for a corrected handoff; do not mutate/replay the rejected packet.
- All decisions set `dispatch_authorized: false`. A separate approved dispatcher must enforce task approval and capability checks.

## Event shape

```json
{
  "protocol": "heavenzfire.event.v1",
  "event_id": "event-123",
  "event_type": "task.proposed",
  "occurred_at": 1800000000000,
  "source_id": "builder-1",
  "destination_id": "tester-1",
  "correlation_id": "run-123",
  "causation_id": null,
  "evidence_refs": ["sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
  "body": { "task_id": "task-123", "summary": "review proposal" }
}
```

Supported event types: `task.proposed`, `task.result`, `agent.heartbeat`, `audit.recorded`, `control.requested`.

## API

```js
const { createHandoffRouter } = require('./packet-handoff-router.cjs');

const router = createHandoffRouter({
  keyring,                    // trusted key registry from signed-packet-auth
  store,                      // atomic chain store from signed-packet-auth
  knownAgents: ['builder-1', 'tester-1'],
  routes: { 'task.proposed': ['tester-1'] }
});

const decision = await router.route(rawSignedPacket);
```

A `route_decided` result is a routing decision, not delivery confirmation. A `rejected` result is terminal for that signed packet sequence. Transport delivery, durable outbox/inbox, receipt acknowledgements, task approval, capability authorization, cross-host consensus and production key custody remain separate integration gates.

## Tests

```sh
node --test UnifiedField/PacketRouter/packet-handoff-router.test.cjs
```

Tests cover valid routing, allowlist rejection, signed-source binding, evidence-reference validation, replay rejection and invalid route configuration. Passing unit tests do not prove live multi-agent transport or end-to-end handoff.
