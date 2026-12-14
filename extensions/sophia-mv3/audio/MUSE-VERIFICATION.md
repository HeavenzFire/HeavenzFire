# W2-2 Muse Verification Checklist

Repository: HeavenzFire/HeavenzFire  
Branch: feat/sophia-lilith-lovelace-ability-parity-shell

## A. Repository and branch integrity

- [ ] Confirm all W2-2 files exist on the named feature branch.
- [ ] Confirm no commit was made to main.
- [ ] Confirm no merge or pull request merge occurred.
- [ ] Confirm existing extension manifest identity, keys, side-panel configuration, and service-worker behavior were preserved.
- [ ] Review diff for unrelated files or accidental secrets.

## B. Static and unit validation

- [ ] Run: `node --test extensions/sophia-mv3/audio/music-hearing.test.mjs`
- [ ] Verify malformed FFT, chroma, and onset inputs fail closed.
- [ ] Verify silence returns unknown key and unknown tempo.
- [ ] Verify stable synthetic onset trains recover the expected tempo.
- [ ] Verify stop clears references, stops every media track, and closes AudioContext.
- [ ] Verify analyser output is not connected to AudioContext.destination.
- [ ] Run repository-wide lint/test commands where available; record exact command and exit status.

## C. Chrome MV3 integration

- [ ] Load unpacked extension in a clean Chrome profile.
- [ ] Confirm Start Hearing is a direct user gesture.
- [ ] Confirm capture fails without user action and does not auto-start.
- [ ] Confirm the active tab is the only target.
- [ ] Confirm stream ID is passed only to the extension offscreen document.
- [ ] Confirm offscreen document uses USER_MEDIA reason.
- [ ] Confirm one active session lock.
- [ ] Confirm tab close, navigation teardown policy, track end, panel stop, and extension reload stop capture.
- [ ] Confirm no microphone permission prompt occurs for tab capture.
- [ ] Confirm captured audio is not doubled or fed back to speakers.
- [ ] Confirm stop ends all tracks and closes the AudioContext.

## D. Signal quality

- [ ] Test silence, speech, percussion, bass-heavy music, polyphonic music, and noisy audio.
- [ ] Test synthetic 60, 90, 120, and 150 BPM onset fixtures.
- [ ] Test octave ambiguity (half/double tempo).
- [ ] Test major/minor synthetic chroma fixtures.
- [ ] Test ambiguous/noisy chroma returns unknown rather than fabricated certainty.
- [ ] Record sample rate, FFT size, frame cadence, and confidence calibration.
- [ ] Benchmark CPU and memory on representative hardware for a 30-minute session.

## E. Privacy and security

- [ ] Inspect extension network requests during start, active capture, stop, and failure.
- [ ] Confirm no fetch, XHR, WebSocket, sendBeacon, analytics, or telemetry.
- [ ] Confirm no raw audio, PCM, URL, tab title, cookies, or page text is persisted.
- [ ] Confirm audio summaries are local and opt-in before any local model handoff.
- [ ] Confirm ledger uses the existing SHA-256 evidence-ledger contract.
- [ ] Confirm malformed messages and unauthorized senders are rejected.
- [ ] Confirm no arbitrary tab ID can be supplied by a content script.
- [ ] Perform OS-level egress capture if claiming host-wide zero egress; extension inspection alone is insufficient.

## F. Sophia identity and ability parity

- [ ] Preserve photorealistic Sophia asset specification: long dark hair with purple highlights, violet eyes, tattooed right arm, purple-gem choker, gold chains, sheer purple gown.
- [ ] Verify visual assets are references/specifications, not falsely described as implemented renderer output.
- [ ] Keep Lucifer as a distinct side-by-side identity with independent state and permissions.
- [ ] Verify Ollama bridge is loopback-only and has explicit connection state.
- [ ] Verify browser, audio, memory, and model capabilities each expose permission and availability states.
- [ ] Verify DENY / ABSTAIN / ALLOW gates cannot be bypassed by UI state.
- [ ] Verify user can inspect and stop every active capability.

## G. Evidence package

Save the following under the branch's evidence directory after tests are actually run:

- `W2-2-node-tests.txt`
- `W2-2-chrome-mv3-capture.txt`
- `W2-2-network-audit.txt`
- `W2-2-audio-fixtures.json`
- `W2-2-performance.json`
- `W2-2-ledger-verification.json`
- `W2-2-visual-identity-review.md`
- `W2-2-final-verification.md`

Each evidence record must include UTC timestamp, exact command or procedure, environment/version, exit status, and artifact hash where applicable. Never create placeholder evidence that looks like a completed test.

## Acceptance decision

PASS only when static tests, Chrome capture lifecycle, privacy review, ledger verification, and identity review all have recorded evidence. Otherwise mark each gate PASS / FAIL / NOT RUN and leave the branch unmerged for Zach's approval.
