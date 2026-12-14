# Sovereign Music

Local-first music library, browser audio analysis, generation adapters, and rights provenance. This is an isolated prototype; it does not upload, stream, fingerprint, or phone home.

## Principles
- Files remain in a user-selected local directory. The library stores metadata and SHA-256 digests, never audio bytes.
- Browser analysis runs in WebAudio after an explicit user gesture and file selection.
- Generation is adapter-based and local-endpoint-only by default. No hosted provider is configured.
- Rights are explicit records. Unknown rights remain unknown; importing a file does not grant generation, remix, distribution, or training rights.
- No telemetry, ads, analytics, account requirement, or background microphone capture.

## Layout
- `src/library.mjs`: local filesystem scan and manifest index.
- `src/analysis.mjs`: deterministic PCM feature extraction.
- `src/generation.mjs`: local adapter contract and guarded request flow.
- `src/rights.mjs`: provenance and permission policy.
- `web/audio-analysis.mjs`: WebAudio file analysis with no microphone access.
- `test/*.test.mjs`: Node built-in tests.

## Use
Node 20+:
```sh
node --test
```
Library:
```js
import { scanLibrary } from './src/library.mjs';
const index = await scanLibrary('D:/Music');
```
Browser:
```js
import { analyzeFile } from './web/audio-analysis.mjs';
const report = await analyzeFile(file); // File from a user-operated <input type=file>
```

Generation adapter contract expects a local service implementing POST /v1/generate and returning JSON with an output path or job ID. The caller must configure the loopback endpoint explicitly. The adapter never chooses a provider, downloads a model, or grants rights by itself.

## Scope and limits
This is a functional foundation, not a DAW, streaming service, copyright clearance system, or model. Format support for library indexing is extension-based; decoding depends on the browser. SHA-256 establishes file identity, not ownership or authorship. Rights metadata is user-attested and must be independently verified before release.
