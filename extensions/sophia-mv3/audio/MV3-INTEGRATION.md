# Sophia MV3 Music Hearing — W2-2

## Scope and honest status

This package adds a local WebAudio feature engine and deterministic estimator tests. It does not claim that the engine is wired into an installed extension, that tab capture has been exercised in Chrome, or that acoustic key/tempo estimates are production-validated. The MV3 integration below is the required adapter contract.

## MV3 capture lifecycle

1. The user opens Sophia's side panel and presses **Start hearing this tab**.
2. The side-panel sends a start request to the extension service worker.
3. The service worker checks the sender is an extension page, resolves the active tab, and invokes `chrome.tabCapture.getMediaStreamId({targetTabId})` inside the user-initiated flow.
4. The service worker ensures the singleton offscreen document exists using `chrome.offscreen.createDocument`, reason `USER_MEDIA`.
5. It sends the stream ID to the offscreen document via `chrome.runtime.sendMessage`.
6. The offscreen document calls `getUserMedia({audio:{mandatory:{chromeMediaSource:"tab",chromeMediaSourceId:streamId}},video:false})`.
7. It attaches the stream to `SophiaMusicHearing`. The analyser is intentionally not connected to `AudioContext.destination`, preventing feedback and duplicate audio playback.
8. It emits bounded feature summaries to the side panel. Raw audio remains in memory and is never persisted.
9. Stop, tab removal, track end, runtime error, or panel stop closes the stream and AudioContext and clears buffers.

Chrome 116+ supports a tab-capture stream ID acquired by an extension service worker being consumed in an offscreen document. Validate behavior against the minimum Chrome version declared by the extension. An offscreen document is an extension document, not a second service worker; Chrome permits one offscreen document per extension profile.

## Manifest additions

Merge these keys into the existing MV3 manifest; do not replace the existing manifest or its identity:

```json
{
  "permissions": ["tabCapture", "offscreen"],
  "background": { "service_worker": "background.js", "type": "module" }
}
```

The `storage` permission is unnecessary for the audio engine itself. Add it only if an independently reviewed settings feature requires it. No microphone permission is needed for tab audio. Do not add broad host permissions, `<all_urls>`, webRequest, debugger, or scripting for this feature.

If the existing service worker is not an ES module, keep it classic and load the engine from the offscreen module document instead. Avoid changing the background worker type without checking existing imports and service-worker compatibility.

## Service worker adapter sketch

```js
const OFFSCREEN_URL = "audio/offscreen.html";
let creating;
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
  });
  if (contexts.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ["USER_MEDIA"],
      justification: "Process user-selected tab audio locally for music analysis."
    }).finally(() => { creating = undefined; });
  }
  await creating;
}
async function startHearing(tabId) {
  if (!Number.isInteger(tabId)) throw new TypeError("tabId required");
  const streamId = await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
  await ensureOffscreen();
  return chrome.runtime.sendMessage({target:"offscreen",type:"AUDIO_START",streamId});
}
async function stopHearing() {
  return chrome.runtime.sendMessage({target:"offscreen",type:"AUDIO_STOP"});
}
```

Call `startHearing` only from the explicit side-panel click path after validating the sender and tab. Never accept arbitrary tab IDs from content scripts. Add a single-active-session lock and reject concurrent starts. A production adapter must handle `chrome.runtime.lastError`, stream termination, tab removal, extension update/reload, and offscreen-document teardown.

## Offscreen document contract

`audio/offscreen.html` loads a module script. The module imports `music-hearing.mjs`, consumes the stream ID, creates the tab-capture MediaStream, attaches the engine, and responds to `AUDIO_STOP`. It should send only bounded feature summaries (RMS, centroid, flux, onset timestamps, chroma, BPM/key candidates) to the side panel. Never send PCM samples or encoded audio through extension messaging.

## Feature interpretation

- FFT: 8192 samples by default; frequency resolution is sampleRate / fftSize.
- RMS: normalized waveform energy.
- Centroid: magnitude-weighted frequency center.
- Flux: positive spectral change between frames.
- Onset: adaptive threshold baseline with a refractory interval.
- Tempo: onset interval candidate estimator; replace with onset-envelope autocorrelation and octave disambiguation before production acceptance.
- Key: 12-class chroma correlation against major/minor profiles; return unknown when evidence is weak.
- Confidence: relative candidate separation, not calibrated probability.

The estimator is a musical-feature aid, not a trained music understanding model. It does not identify lyrics, instruments, artist, song, or emotional state.

## Ledger contract

Reuse `UnifiedField/FieldCore/evidence-ledger.cjs` via the extension's approved local ledger bridge. The browser extension must not import Node filesystem modules. The local bridge appends normalized events using the existing schema:

```js
{
  taskId: "sophia-audio",
  kind: "audio.session.started" | "audio.features.sampled" | "audio.session.stopped" | "audio.session.failed",
  summary: "Local tab-audio analysis state transition",
  actor: "sophia-mv3",
  observedAt: new Date().toISOString(),
  artifactSha256: null
}
```

Feature samples should be aggregated (for example, at most one event every 5 seconds) and contain numeric summaries only. Do not store raw audio, transcript, tab title, URL, cookies, or page content. A session start/stop event is sufficient for basic auditability. Ledger failure must fail closed for persistence but must not silently continue claiming an auditable session.

## Zero-telemetry policy

- No fetch, WebSocket, beacon, analytics SDK, crash upload, or third-party endpoint in the audio module.
- No raw audio or PCM persistence.
- No automatic microphone capture.
- No automatic tab capture on install, navigation, or browser startup.
- Explicit user action starts capture; explicit stop ends it.
- No tab URL/title in ledger records by default.
- No audio-derived content sent to Ollama unless the user separately enables and authorizes that local bridge route.
- A local-only design is not proof of host-wide zero egress. Validate extension behavior with network inspection and OS-level egress tests.

## Required acceptance gates

See `MUSE-VERIFICATION.md`. Do not mark audio integration complete based only on unit tests: Chrome permission, capture lifecycle, teardown, and network-isolation evidence are mandatory.
