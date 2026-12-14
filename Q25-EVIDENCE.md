# Q25 Evidence — HeavenzFire/HeavenzFire

- Worker: Q25 Offline Translation
- Branch: fractal/q25-offline-translation-20261214
- Base: main
- Governance: branch-only; no merge to main; GPT prepares, Muse verifies, Zach approves.
- Scope: offline backend adapter, local glossary, document text I/O, voice adapter contract, unit tests, evaluation protocol.

## Claimed vs measured

| Claim | Measured evidence |
|---|---|
| Branch exists | GitHub branch creation returned success |
| Files committed | GitHub Contents API returned commit SHAs for each file |
| Unit tests pass | NOT RUN in this session; do not claim pass |
| Live Argos inference | NOT RUN; no local model package provisioned |
| Voice transcription/synthesis | NOT IMPLEMENTED; adapter contract only |
| Offline install | NOT VERIFIED |
| Zero egress | No outbound client in authored modules by inspection; firewall and packet-capture verification pending |
| Translation accuracy | NOT MEASURED; no benchmark corpus/model pinned |

## Files

- translation/engine.py
- translation/glossary.py
- translation/documents.py
- translation/voice.py
- translation/cli.py
- translation/glossaries/example-en-es.json
- tests/test_translation.py
- translation/evaluation/README.md

## Required next verification

1. Muse reviews architecture, dependency/license provenance, glossary replacement semantics, document parser safety, and CLI behavior.
2. Run the unit suite in a clean environment and attach raw output.
3. Provision a pinned local model and measure real language-pair quality against a frozen corpus.
4. Verify offline install and enforce default-deny egress with host policy plus packet capture.
5. Add actual local ASR/TTS adapters and test with synthetic consented audio.
6. Zach approves before any merge; this branch is not merged.
