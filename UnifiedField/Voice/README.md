# HeavenzFire Voice — local-first speech runtime and source intake

The voice subsystem separates owned-recording inventory from speech inference. It does not claim a trained voice clone exists, and it does not silently fall back to hosted speech services.

## Current capability

- Read-only, local inventory of supported audio files in a user-designated folder, including SHA-256 and WAV technical metadata.
- Replaceable STT/TTS contracts with local process adapters for Whisper.cpp (\`whisper-cli\`) and Piper.
- Loopback-only HTTP endpoints for local transcription, speech synthesis, status, and explicit interruption.
- Explicit per-capture microphone consent; transcripts are marked for user review and never confer action authorization.
- Temporary input/output files are removed after each local engine invocation; raw audio and transcripts are not written to the application ledger or service logs.
- No remote speech provider, network fallback, browser speech-recognition API, or automatic model download.
- Text-only operation when either local model is missing or unavailable.

The service binds to \`127.0.0.1:8793\` by default to avoid colliding with the existing Tesla voice service on \`8796\`. It is not started automatically by the Unified Field launcher and does not replace that service.

## Configure local engines

Install the binaries and model files yourself after reviewing their licenses and hardware requirements. Set these environment variables before starting \`voice-service.cjs\`:

- \`HF_WHISPER_CPP_BIN\`: \`whisper-cli\` executable path (or executable name on \`PATH\`).
- \`HF_WHISPER_MODEL\`: local Whisper.cpp model file.
- \`HF_PIPER_BIN\`: Piper executable path (or executable name on \`PATH\`).
- \`HF_PIPER_MODEL\`: local Piper voice model file.

The service checks that the configured model files exist. This is only a configuration check; a real model load and offline inference smoke test are still required. No model is downloaded automatically. WAV/RIFF input is required for STT in this version.

## Local API

- \`GET /health\` and \`GET /api/voice/status\` report local engine availability and whether text-only fallback is active.
- \`GET /api/voice/catalog\` inventories owned source recordings without modifying them.
- \`POST /api/voice/transcribe\`: send \`Content-Type: audio/wav\` and \`X-HF-Voice-Consent: capture\`. Returns an editable transcript with \`requiresUserReview: true\` and \`actionAuthorization: not_granted\`.
- \`POST /api/voice/speak\`: send JSON \`{ "text": "..." }\`. Returns base64 WAV audio and any timed viseme marks supplied by the selected TTS adapter.
- \`POST /api/voice/playback/complete\`: JSON \`{ "speechId": "..." }\`; closes the active speech lifecycle after the client finishes playback.
- \`POST /api/voice/interrupt\`: aborts active synthesis and returns \`stopPlayback: true\`; the client must also stop its own audio element. A new speech request also interrupts the previous one.

Do not reverse-proxy or expose these endpoints to LAN/WAN interfaces without a separate authenticated threat-model review.

## Privacy and safety

- Microphone access remains a browser permission and user-gesture decision. The service does not open a microphone device itself.
- Each transcription request requires the explicit consent header. That header is a caller assertion, not cryptographic proof of a human gesture or an authentication boundary; a future microphone UI must request browser permission on a visible user gesture and send the header only for that capture. Local processes can forge it. No continuous listening is implemented.
- Audio is held in memory by the service and written only to a private temporary directory when required by Whisper.cpp; that directory is deleted in \`finally\`. Piper output uses the same transient pattern.
- Temporary-file deletion is best-effort, not forensic secure erasure. Host swap/pagefile, crash dumps, OS telemetry, and endpoint-security software are outside this process's control.
- STT output is untrusted text. The caller must show it for review and route accepted text through the same policy/approval boundary as typed input. This service does not invoke the Digital Brain task router.
- Browser \`SpeechRecognition\` and \`speechSynthesis\` are intentionally not used as fallbacks because their processing location can be platform-dependent.
- New TTS requests cancel the previous synthesis. The explicit interrupt endpoint aborts the active local child process; the client must stop its own audio element. Acoustic barge-in still requires client-side VAD/echo cancellation to call the interrupt endpoint while playback is active.
- Timed viseme callbacks are exposed for avatar renderers. The client should schedule marks against the returned audio playback clock and call playback/complete or interrupt. Piper does not provide phoneme alignment in this adapter; accurate phoneme-level lip sync is not claimed.

## Source recordings and identity

To inventory recordings already owned by the creator:

1. Copy or export existing masters/vocal stems into a user-selected local folder.
2. Run \`node .\\UnifiedField\\Voice\\index-voice-sources.cjs 'D:\\HeavenzFire-Audio' '.\\UnifiedField\\Voice\\voice-source-catalog.json'\`.
3. Inspect the generated catalog. It contains local relative paths and hashes; keep it private if filenames are sensitive.

The catalog is a source-intake stage, not a trained voice clone. Singing/rapping recordings can provide identity information, but effects, backing tracks, mastering, and musical delivery can degrade speech-model training. Do not download, enroll, or train on anyone else's voice. A generic Piper voice is not the creator's voice.

## Sophia Room integration boundary

The runtime exposes \`onSpeechStart\`, \`onViseme\`, and \`onSpeechEnd\` callbacks for a Sophia Room renderer. The timed-mark/callback seam and playback lifecycle are implemented; the client-side renderer must schedule marks and stop its audio element. Digital Brain/Avatar Body wiring, browser microphone UX, acoustic VAD/echo cancellation, phoneme alignment, and end-to-end avatar lip sync remain outstanding. See [\`docs/SOPHIA_ROOM_LOCAL_VOICE.md\`](../../docs/SOPHIA_ROOM_LOCAL_VOICE.md) for the complete latency budget and implementation boundary.

## Tests

Run from the repository root with Node.js 20+:

\`\`\`powershell
node --check UnifiedField/Voice/voice-pipeline.cjs
node --check UnifiedField/Voice/voice-service.cjs
node --test UnifiedField/Voice/*.test.cjs
\`\`\`

Unit tests use deterministic fake engines. They verify adapter contracts, consent, fallback, cancellation, endpoint behavior, and viseme hooks; they do not validate model quality, actual microphone hardware, offline host behavior, or target-machine performance.
