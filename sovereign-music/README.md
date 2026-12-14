# Sovereign Music

Local-first music library, browser audio analysis, generation adapters, and rights provenance. This subsystem does not upload, stream, fingerprint remotely, or phone home.

## Features
- Local library indexing with streaming SHA-256; metadata only in the manifest.
- WebAudio decoding of a user-selected file (no microphone capture).
- PCM metrics, Goertzel spectral centroid/band power, and onset-energy autocorrelation tempo estimate.
- Consent-gated Sophia hearing bridge publishes analysis metadata only; no audio or file path is sent.
- Loopback-only generation adapter and explicit rights permissions.

## Use
Node 20+: `node --test sovereign-music/test/*.test.mjs`.
Browser: import `analyzeFile` from `web/audio-analysis.mjs` and pass a File obtained from a user-operated file picker.
Sophia: inject an application-owned `publish(event)` function into `createSophiaHearingBridge`; call `setConsent(true)` only after an explicit user choice. No undocumented Sophia API is assumed.

Rights are user-attested metadata, not legal clearance. Unknown rights deny generation. Generation and distribution permissions are separate. SHA-256 proves file identity, not ownership. This is not a DAW, copyright clearance system, streaming service, or audio-generation model.
