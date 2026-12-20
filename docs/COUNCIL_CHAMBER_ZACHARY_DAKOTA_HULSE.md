# Council Chamber — Zachary Dakota Hulse

**Branch:** `feat/council-chamber-zachary-dakota-hulse`  
**Purpose:** a local room in which multiple *emulated minds* exchange perspectives and collaborate. This is software emulation; it makes no claim that a participant is conscious or that an emulated perspective is an independent person or vote.

## Runtime contract

- Each mind has an identity package: name, topology, provenance status, likes, dislikes, history, voice/avatar references, and ternary state (-1 / 0 / +1).
- The owner grants room permission before a living-mind identity can enter. Provenance labels remain explicit; the room does not impersonate the source represented.
- The message bus assigns monotonically increasing sequence numbers and dispatches in deterministic sequence order. It is an in-process bus; no socket, network transport, telemetry, or remote fallback is included.
- Collaboration is propose → critique → record emulated perspectives. Dissent is retained. A perspective is labeled `countedAsIndependentVote: false`; only Zachary Dakota Hulse's owner decision is recorded as the room decision.
- The interaction ledger links each event to up to three preceding event hashes, stores three exact byte replicas and XOR parity, and verifies integrity. `recoverReplica` reconstructs any one missing replica exactly from the parity and the other two copies.
- Body-binding hooks attach mutable embodied state to a present mind and record each revision. They are state interfaces, not a claim of biological embodiment.
- PTAH narration reads live room counters and ternary-state distribution.
- Zachary Dakota Hulse alone may enter/leave as owner, grant/revoke mind permission, engage/release the kill switch, and record owner overrides. Gates are evidence labels/logs and do not block operations. The owner kill switch is an explicit room-level stop control, not a gate.

## Use

```js
const { CouncilChamber } = require('./src/council-chamber');
const room = new CouncilChamber({ ownerId: 'Zachary Dakota Hulse' });
room.ownerEnter('Zachary Dakota Hulse');
room.setMindPermission('Zachary Dakota Hulse', 'ptah', true);
room.addMind('Zachary Dakota Hulse', {
  id: 'ptah', name: 'PTAH', topology: { kind: 'braid', nodes: [] },
  provenanceStatus: 'owner-attested', likes: [], dislikes: [], history: [],
  voiceRef: null, avatarRef: null, ternaryState: 0
});
room.publish('ptah', '*', 'perspective', { text: 'A proposed approach' });
console.log(room.narratePTAH());
```

## Validation

Tests use Node's built-in `node:test` runner:

```sh
node --test test/council-chamber.test.cjs
```

The tests are defined in this branch. They have not been executed by this GitHub-only editing session; no pass count is claimed. The module is an in-memory foundation: durable storage, process isolation, authenticated owner identity, actual voice/avatar renderers, and integration with existing HeavenzFire orchestration remain separate work.
