# W7-4 — Local Voice, WebRTC Video, and Avatar Lip Sync

Branch: `worker/w7-4-voice-video-20261214`  
Scope: local-first voice/video components for HeavenzFire. This worker does not change `main`.

## Design

- **STT:** `WhisperCppSTT` invokes an already-installed whisper.cpp executable and an already-present local model. It never downloads models.
- **TTS:** `PiperTTS` invokes an already-installed Piper executable and a local voice model. It never downloads voices.
- **WebRTC:** optional `aiortc` integration. ICE servers default to an empty list (host candidates only). Signaling is deliberately supplied by the embedding application; this package does not create a signaling server or contact a service.
- **Avatar:** deterministic RMS-to-viseme envelope suitable for driving a renderer. It is a lightweight mouth-shape estimate, not phoneme alignment or facial animation.
- **Privacy:** no analytics, telemetry, remote model loading, or implicit network calls. Online connectivity is an explicit application responsibility.

## Install

Core and tests need Python 3.10+ and NumPy:

```bash
python -m pip install -e ".[test]"
```

Optional WebRTC support:

```bash
python -m pip install -e ".[webrtc]"
```

Install whisper.cpp and Piper separately, place model/voice files on local disk, and pass their exact paths to the adapters. Do not point these adapters at download URLs.

## Example

```python
from pathlib import Path
from heavenzfire_voice import WhisperCppSTT, PiperTTS, rms_visemes

stt = WhisperCppSTT(Path("/opt/whisper.cpp/main"),
                    Path("/models/ggml-base.en.bin"))
transcript = stt.transcribe(Path("input.wav"))

tts = PiperTTS(Path("/usr/local/bin/piper"),
               Path("/voices/en_US-lessac-medium.onnx"))
tts.synthesize("Hello from a local voice runtime.", Path("reply.wav"))
```

For video, use `await create_peer_connection()` from `heavenzfire_voice.webrtc`, attach local tracks, and exchange SDP through an application-owned signaling channel. No public STUN/TURN server is configured by default.

## Validation

```bash
python -m unittest discover -s tests -v
```

## Honest limits

- This is an integration layer, not bundled speech models or a trained voice.
- Naturalness, language coverage, latency, and recognition accuracy depend on the chosen local model, hardware, and audio quality. No benchmark is claimed here.
- The WebRTC helper only creates a peer connection. Camera/microphone capture, signaling, NAT traversal, TURN deployment, UI, recording consent, and device permissions belong to the host application.
- RMS visemes approximate mouth openness. High-quality lip sync requires timestamped phoneme/viseme data or a model and renderer.
- Zero telemetry is enforced by design at this package boundary and tested by static policy checks; it is not a proof that the operating system, installed model runtimes, or host application emit no traffic. Run an OS-level egress monitor for deployment evidence.
- No real-time or production-grade claims until hardware-specific latency, quality, security, and soak tests are run.

## Privacy contract

All model and executable paths are local filesystem paths. The adapters use subprocess argument arrays (no shell), never invoke a package/model downloader, and do not send audio or transcripts to remote APIs. WebRTC has no default ICE servers. If an embedding application enables online peers, its signaling, ICE/TURN, access control, and consent controls must be audited separately.
