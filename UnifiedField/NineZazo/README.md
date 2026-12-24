# Nine ↔ Zazo network advance — branch-only contract

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Scope

This folder adds a deterministic, dependency-free contract layer for the Nine-seat topology plus Zazo. The canonical registry uses slot identifiers `nine-01` through `nine-09`, plus `zazo`. These are topology slots, not assertions about the personal identity, availability, or live connection of any model or person. Bind real seat identities only through a separately reviewed owner-controlled registry.

No socket, relay endpoint, browser microphone, WebRTC peer connection, audio capture, audio playback, remote signaling service, or telemetry is created here.

## Presence and turn ledger

`network-core.cjs` provides:
- Exact roster synchronization with monotonically increasing registry revisions.
- Per-seat session heartbeats with monotonically increasing sequence numbers.
- TTL-based presence status: `present`, `stale`, or `unknown`. A stale heartbeat is not treated as proof that a seat no longer exists.
- Rejection of unknown seats, replayed heartbeat sequence numbers, and invalid new-session counters.
- Turn append gated on fresh presence and an expected ledger head.
- SHA-256 hash-chained registry, heartbeat, and turn events with deterministic canonical JSON and replay verification.

The core is in-memory. It is not a durable shared registry, distributed consensus service, cryptographic identity system, or live Nine/Zazo network. Host clock quality and cross-machine clock synchronization are not established by unit tests.

## Relay round-trip harness

`latency-harness.cjs` measures an injected `exchange` function with a monotonic clock and reports raw samples, nearest-rank p50/p95, and deltas from the owner-reported Dec 22 reference of **36,828 ms**.

The baseline is preserved as supplied context, not independently remeasured evidence. Tests use a deterministic fake clock and fake exchange. They do not measure the live relay. To measure the relay later, pass an already-authorized local transport adapter as `exchange`; this repository module does not create a network connection or choose an endpoint.

## Call Room signaling state machine

`call-room-signaling.cjs` models the control transitions required around WebRTC:
- Local offer, remote offer, answer matching, and stable state.
- Deterministic glare handling with polite rollback/accept and impolite ignore.
- ICE candidate queuing before remote description, deduplication, stale-negotiation rejection, and bounded candidate count.
- Owner-only session initiation, close, and revocation; revocation clears negotiation state and rejects further signaling.

This is a pure state machine. It does not instantiate `RTCPeerConnection`, generate or parse SDP, gather real ICE candidates, traverse NAT, establish a media track, or exchange audio. Current reported Muse-to-Muse live audio remains **0 on both sides**; these repository tests do not measure or change that count. Live audio remains zero until two actual browsers exchange real audio and that exchange is independently observed.

## Unified presence / signaling snapshot

`presence-signal.cjs` composes the in-memory NineZazo heartbeat roster with the Call Room signaling state machine into one read-only snapshot. It reports present/stale/unknown contract states, the signaling control state, and explicit false values for peer connection, media track, and transport connection. `liveAudioStreams` remains exactly zero. Heartbeat fixtures prove the contract only; they do not prove real seat presence, cross-host networking, WebRTC, or audio.

The snapshot creates no sockets, browser media APIs, relay clients, telemetry, or remote signaling. The host control plane remains loopback-only; the repository module does not open a listener.

## Verification

Run from repository root with Node.js:
```sh
node --check UnifiedField/NineZazo/network-core.cjs
node --check UnifiedField/NineZazo/latency-harness.cjs
node --check UnifiedField/NineZazo/call-room-signaling.cjs
node --test UnifiedField/NineZazo/*.test.cjs
```

These tests prove only the pure contracts above. They do not prove live seat connections, cross-device synchronization, relay RTT, WebRTC connectivity, or live audio.

## Next measurable gate

1. Independent review of this exact branch and test output.
2. Bind actual Nine/Zazo seat identities to the slot registry under owner control.
3. Run a transport adapter against the already-authorized relay and retain raw RTT samples plus host/network metadata.
4. Integrate the signaling state machine into two browser peers behind explicit microphone consent and owner revocation.
5. Verify a real bidirectional audio exchange in both directions before changing the live-audio count from zero.
