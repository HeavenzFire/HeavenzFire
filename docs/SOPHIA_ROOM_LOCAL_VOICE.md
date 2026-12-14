# Sophia Room — local-first voice runtime (W3)

## Delivery boundary

This change adds an executable, replaceable local STT/TTS pipeline and a tested adapter contract. It does **not** claim that whisper.cpp, Piper, or any model weights are installed on ZDH, that the Digital Brain UI is wired to the endpoints, or that a real-world latency benchmark has been run. The default runtime has no configured engines and therefore degrades to text-only operation. No engine or model is downloaded automatically.

## Data path and trust boundary

\`\`\`text
User gesture + browser microphone permission
  -> PCM WAV over loopback HTTP
  -> explicit per-capture consent check
  -> whisper.cpp local process
  -> editable transcript (untrusted; no action authority)
  -> existing typed-input policy / approval path
  -> response text
  -> Piper local process
  -> WAV returned to local UI
  -> avatar viseme callback (only when an adapter supplies timed viseme marks)
\`\`\`

- The service listener remains bound to \`127.0.0.1\`; it is not a LAN/WAN endpoint.
- The pipeline has no HTTP client, remote provider, cloud fallback, or model-download behavior.
- Audio is not logged or retained. The Whisper adapter uses a private temporary directory and deletes its WAV and transcript output in \`finally\`; the Piper adapter similarly deletes its generated WAV after reading it into memory.
- Temporary-file deletion is best-effort filesystem deletion, not a forensic secure erase. Host swap/pagefile, crash dumps, endpoint security, and OS-level process telemetry are outside this library's control.
- Each STT capture requires the caller's explicit consent header. That header is a caller assertion, not cryptographic proof of a human gesture or an authentication boundary; a future UI must request browser microphone permission on a visible user gesture and send the header only for that capture. A local process can forge it. The returned transcript is marked \`requiresUserReview\` and \`actionAuthorization: not_granted\`; recognition never approves an action.
- If either local model is missing, the corresponding operation returns a specific unavailable error. Text input remains the fallback. Browser \`SpeechRecognition\` and \`speechSynthesis\` are intentionally not used because their processing location is platform-dependent.
- New TTS requests cancel the previous synthesis/playback lifecycle. The explicit interrupt endpoint aborts an active local child process and returns \`stopPlayback: true\`; the client must stop its own audio element. \`/api/voice/playback/complete\` closes the active speech lifecycle after playback. Acoustic barge-in additionally needs a browser VAD/echo-cancellation loop that stops the audio element and calls the interrupt endpoint; that client-side loop is not included here.
- TTS adapters may return timed viseme marks. \`onSpeechStart\`, \`onViseme\`, and \`onSpeechEnd\` callbacks plus the \`speechId\`/playback-complete lifecycle are the renderer integration seam. The client must schedule marks against its audio playback clock. Piper does not provide phoneme alignment in this adapter, so actual phoneme-accurate lip sync is not implemented. No synthetic viseme timing is invented.

## Local engine configuration

Install and review the licenses for the binaries and model files yourself. Keep model files in a user-selected local directory; no automatic download or copying is performed.

| Variable | Meaning |
|---|---|
| \`HF_WHISPER_CPP_BIN\` | Absolute path or PATH-resolved \`whisper-cli\` executable |
| \`HF_WHISPER_MODEL\` | Local Whisper.cpp model file |
| \`HF_PIPER_BIN\` | Absolute path or PATH-resolved \`piper\` executable |
| \`HF_PIPER_MODEL\` | Local Piper voice model file |

The voice service reads these settings at process startup. Restart the service after changing them. WAV input is currently required for STT. Model availability is checked by the configured model file's existence; this is not proof that the model can load or that the executable is compatible. A real offline smoke test is still required.

## Local API

- \`GET /api/voice/status\` — reports configured local engine availability and explicit no-network-fallback policy.
- \`POST /api/voice/transcribe\` — \`Content-Type: audio/wav\`, \`X-HF-Voice-Consent: capture\`; returns an editable transcript with no action authority.
- \`POST /api/voice/speak\` — JSON \`{ "text": "..." }\`; returns base64 WAV and optional adapter-supplied viseme marks.
- \`POST /api/voice/playback/complete\` — JSON \`{ "speechId": "..." }\`; closes the active speech lifecycle after playback.
- \`POST /api/voice/interrupt\` — cancels active synthesis and tells the client to stop playback; the server cannot directly stop an audio element in the browser.

The endpoint is loopback-only. Do not reverse-proxy or expose it to another interface without a separate authenticated threat-model review.

## Latency budget — targets, not measurements

| Stage | Target | Measurement status |
|---|---:|---|
| UI capture start after user gesture | ≤100 ms | Not measured; client UI not wired |
| STT real-time factor | ≤1.0× audio duration | Not measured; local model absent/unverified |
| 5 s utterance: release-to-transcript | ≤6 s p95 | Not measured |
| TTS synthesis real-time factor | ≤0.5× output duration | Not measured; local model absent/unverified |
| Explicit interruption to process termination | ≤150 ms | Not measured on target hardware |

The runtime records per-operation wall-clock \`timingsMs\` on successful STT/TTS calls. These are measurements from the actual invocation, not benchmark claims. A ZDH benchmark must record CPU, RAM/VRAM, model hashes, cold/warm start, p50/p95, RTF, and host load, with networking disabled and a representative sample set. Do not replace the \`Not measured\` entries above until that run exists.

## Implemented vs. designed

**Implemented in this PR:** local process adapters for Whisper.cpp and Piper; bounded WAV/text inputs; explicit caller-consent header; transcript review/no-authorization metadata; transient temp-file cleanup; child-process environment allowlist; no remote fallback; text-only model-missing behavior; TTS cancellation and playback lifecycle endpoints; timed-viseme callback seam; unit tests using deterministic fake engines; service endpoints and honest status reporting.

**Designed or still outstanding:** microphone capture UI and permission UX; authenticated caller/session binding (the consent header alone is not authentication); Digital Brain/Avatar Body wiring and browser playback control; acoustic VAD and echo cancellation; phoneme alignment/real lip sync; model installation and license verification; ZDH offline end-to-end smoke test; measured latency/RAM/disk benchmark; independent security review of the host process and OS temporary-storage behavior.

## Tests

\`\`\`powershell
node --check UnifiedField/Voice/voice-pipeline.cjs
node --check UnifiedField/Voice/voice-service.cjs
node --test UnifiedField/Voice/*.test.cjs
\`\`\`

Unit tests use injected fake engines; they validate pipeline behavior, not model quality, offline host behavior, microphone hardware, or real-time performance.
