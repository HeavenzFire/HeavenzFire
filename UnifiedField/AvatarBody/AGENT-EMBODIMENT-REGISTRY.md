# Agent Embodiment Registry

The Avatar Body and Digital Brain already provide the first simulated embodiment. This registry adds the missing durable identity layer: each canonical orchestrator role receives a stable agent ID and separately replaceable avatar, voice, and body references.

## Contract

- Schema: `heavenzfire.agent-embodiment-registry.v1`.
- Identity is keyed by the canonical role ID from `LocalOrchestrator/agent-manifest.json`.
- Avatar, voice, and body providers are replaceable references; the registry does not create avatars, clone voices, or claim that referenced assets exist.
- Credentials, API keys, consent artifacts, and private media are never stored here.
- Missing asset IDs remain null. A missing avatar or voice must not be presented as connected or trained.
- Updates preserve `createdAt`, advance `updatedAt`, validate the entire document, and publish via a same-directory temporary file and atomic rename.
- Symlink/non-regular registry paths, malformed documents, duplicate IDs, unsupported providers, and files over 1 MiB fail closed.

## Local use

```js
const { createAgentEmbodimentRegistry } = require('./agent-embodiment-registry.cjs');
const registry = createAgentEmbodimentRegistry({
  filePath: process.env.HEAVENZFIRE_AGENT_EMBODIMENTS,
  initialAgents: require('../LocalOrchestrator/agent-manifest.json').agents
});
const architect = registry.get('architect');
```

Set `HEAVENZFIRE_AGENT_EMBODIMENTS` to a private local data path outside the Git checkout, for example `%LOCALAPPDATA%\\HeavenzFire\\state\\agent-embodiments.json`. The module requires an explicit path and does not create a default persistent file inside the repository.

## Verification

```powershell
node --test .\\UnifiedField\\AvatarBody\\agent-embodiment-registry.test.cjs
```

The registry is now loaded by the Avatar Body server and the runtime maintains isolated simulated body state per canonical role. The server exposes read-only agent/embodiment discovery endpoints and accepts an optional agentId on existing state, event, observation, perception, and movement routes. It still does not connect role dispatch to live model processes, generate media, or enable physical actuation. Those are separate integration gates.
