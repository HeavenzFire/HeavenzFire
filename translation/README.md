# Q25 — Offline Translation

## Implemented in this branch

- Backend interface with an Argos Translate adapter requiring pre-installed local language-pair models.
- Local JSON glossaries with deterministic longest-first literal replacement.
- TXT/Markdown read/write; optional DOCX and PDF text extraction.
- Local executable adapter contract for voice tools. Suggested separately provisioned engines: whisper.cpp or Vosk for ASR and Piper for TTS. No voice engine is bundled or claimed operational.
- Unit tests use a fake backend; they do not establish model quality.

## Run

Provision Argos Translate and the desired language-pair packages on a trusted staging machine, review package/model licenses, then transfer verified packages and model files to the offline host. No model downloader or network fallback exists in this code.

Run tests with: `python -m unittest discover -s tests -v`

Translate with: `python -m translation.cli input.txt --from en --to es --output output.txt --glossary translation/glossaries/example-en-es.json`

Optional document dependencies: `python-docx`, `pypdf`. Install and verify them before disconnecting.

## Privacy and limits

- Source code contains no telemetry, analytics, HTTP client, or cloud fallback. This is a source inspection claim, not a packet-capture result.
- Default-deny egress must be enforced by the host firewall or sandbox; this package does not configure the firewall.
- Treat documents, glossaries, and models as untrusted. Run parsers without elevated privileges and impose resource limits.
- Verify model provenance, checksums, license, supported languages, and redistribution terms. Model weights are not committed.
- Offline installation on a clean disconnected machine has not been verified.

## Claimed vs measured

| Capability | Evidence/status |
|---|---|
| Backend orchestration + Argos adapter | Code added; live inference not run |
| Glossary application | 2 deterministic test cases planned; test suite not run in this session |
| TXT/Markdown I/O | Unit test added; not run in this session |
| DOCX/PDF | Optional adapters added; not exercised |
| Voice | Local command contract only; ASR/TTS engines not implemented or tested |
| No network code path | Source inspection only; no network capture |
| Translation quality | Not measured; no corpus/model benchmark |
| Offline install | Not measured on clean disconnected host |

See `translation/evaluation/README.md` for the evaluation protocol.
