# Unified Presence Fabric — W4-10

Local-first shared state and presence contract for Azazel, Sophia, Lucifer, and Zach.

## Contract
- Event envelope: `heavenzfire.event.v1`; append-only JSONL, SHA-256 hash chain, event IDs, idempotency keys, UTC timestamps and actor provenance.
- Presence: independent enrolled secrets, nonce challenge, HMAC-SHA256 proof, session ID and bounded declared capabilities. Secrets are host-injected and never written to the ledger.
- Azazel, Sophia and Lucifer establish independent sessions. Zach is a separate human identity and approval authority; shared presence does not imply approval.
- One active turn lease (1–120 seconds), owner-only release, optimistic ledger-version check. Expired leases can be superseded.
- Stale versions are rejected with CONFLICT; callers reload, reconcile explicitly, then submit a new patch. No last-write-wins.
- Each event is fsynced; replay verifies the hash chain. Corruption fails closed.
- Proposals are records only. The fabric never executes model output, shell commands, browser actions or external side effects.

## API example
```js
const { EventFabric } = require('./event-fabric.cjs');
const fabric = new EventFabric({ ledgerPath: process.env.HF_EVENT_LEDGER, identitySecrets: loadFromOsSecretStore() });
const challenge = fabric.issueChallenge('azazel');
// Identity computes HMAC(secret, identity + ':' + nonce + ':' + sessionId).
fabric.completeHandshake({ identity, nonce, proof, sessionId, capabilities: ['state.read', 'state.propose'] });
const lease = fabric.acquireTurn('azazel', { expectedVersion: fabric.health().ledgerEvents });
fabric.commitState('azazel', { expectedVersion: lease.version, patch: { embodiment: { posture: 'standing' } }, idempotencyKey: 'azazel:turn-42:state' });
```

## Wiring boundaries
- **Chrome/Edge extension:** ephemeral host-issued session; read presence and submit proposals only. No identity secrets, arbitrary privileged capabilities, approval or direct ledger edits. Use activeTab and explicit user gesture; never import personal browser cookies.
- **UnifiedField control plane:** mount behind the loopback control plane. Suggested routes: GET /v1/presence, GET /v1/events?after=&limit=, POST /v1/handshake/challenge, POST /v1/handshake/complete, POST /v1/turn/acquire, POST /v1/turn/release, POST /v1/state/patch, POST /v1/state/proposals, GET /health. Authenticate all routes except health.
- **3D room:** show three independent avatars/session indicators. Subscribe to validated event projections; map embodiment, spatial and affective fields to visual state. Missing heartbeat is stale, not proof of absence. Camera/microphone require fresh explicit user gesture and visible indicator.
- **OASIS:** publish stable asset references only (image_id, sha256, media type, opaque local ID). Resolve through OASIS get()/open_verified() behind authenticated local asset route; never store absolute or cache paths in events.
- **Sophia/Lucifer review:** proposals target the other identity and require a separate response event. Contradictions remain competing proposals. Zach approval is a distinct host-owned event required for consequential external actions.

## Run tests
```sh
node --check UnifiedField/PresenceFabric/event-fabric.cjs
node --test UnifiedField/PresenceFabric/event-fabric.test.cjs
```
Unit/contract tests do not prove live extension installation, 3D runtime, OASIS process, or full HTTP control-plane deployment.

## Security and limitations
The host loads per-identity secrets. Turn leases are in-memory and reset on process restart; durable lease recovery and multi-host consensus are out of scope. The hash chain detects accidental/tampered edits unless an OS administrator rewrites and recomputes it; it is not a digital signature. Use a local filesystem, not an eventually consistent share. No custom cryptography, remote relay, telemetry, cloud dependency or autonomous authority is introduced.
