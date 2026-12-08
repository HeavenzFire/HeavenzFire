# AZRAEL Symbolic Emulator

Version 0.1.0 — local-only research prototype.

AZRAEL is a deterministic software emulator for studying names and descriptions
in Enochic Watcher literature. Records represent claims made by historical texts
and later translations. It does not summon, detect, contact, restrain, or command
supernatural beings.

## Safety and scope

- Registry records are a literature index, not an ontology of real entities.
- CONTAIN and RELEASE alter only an in-memory simulation state.
- RELEASE requires a human-supplied simulation approval identifier.
- No shell execution, filesystem API, model tool access, external network client,
  persistence, autonomous agent, or remote listener is included.
- HTTP service binds only to 127.0.0.1.
- Textual variants are not silently treated as identical. Asael is separate
  from Azazel pending edition-specific evidence.
- Harmful knowledge attributed in a source is summarized, not operationalized.

## Run

Requires Node.js 20 or newer.

    npm test
    npm start

Default endpoint: http://127.0.0.1:18841

## API

- GET /health
- GET /api/entities
- GET /api/entities/azazel
- POST /api/command with JSON such as:

    {"action":"INSPECT","id":"azazel"}
    {"action":"TRACE","id":"shemihazah"}
    {"action":"CONTAIN","id":"azazel"}
    {"action":"RELEASE","id":"azazel","approvalId":"SIM-APPROVAL-TEST-0001"}

The release approval identifier is a simulation gate, not identity
authentication or authorization for any real-world operation.

## Source basis and limitations

Starter records cite chapter-and-verse locations in 1 Enoch, especially
chapters 6–10 and 69. Spellings vary among Ethiopic, Greek, Aramaic witnesses,
translations, and modern transliteration. The registry is intentionally
conservative and incomplete. Verify each record against a named critical
edition or translation before expanding the catalogue. The emulator does not
establish historical events or supernatural claims as factual.
