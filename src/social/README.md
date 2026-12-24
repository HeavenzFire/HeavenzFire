# HeavenzFire Federated Social — W5-12

Dependency-free Node.js ActivityPub core prototype: actor metadata, local notes, visibility addressing, follow/accept/reject/undo, Ed25519 activity integrity primitives, inbox verification hooks, and local moderation.

## Privacy contract
- No advertisements, trackers, pixels, telemetry, behavioral profiling, or data extraction.
- No third-party analytics, remote fonts, or remote scripts.
- No automatic contact discovery or address-book upload.
- Local identity and content remain under instance-operator control.
- Federation delivery is opt-in through an explicitly configured adapter.

## Tests
Run from repository root: node --test src/social/index.test.cjs

## Integration
- Inbox acceptance requires verifyHttpSignature(request, actor, activity); absent verifier fails closed.
- deliver(actor, activity, signature) is an injected transport. No network transport is bundled or silently enabled.
- The transport MUST enforce HTTPS, resolve DNS and reject private, loopback, link-local, multicast and reserved IP ranges after resolution, pin the validated destination to prevent DNS rebinding, impose strict time/body limits, and reject redirects to unvalidated destinations.
- Interoperable ActivityPub HTTP Signatures must cover the required request components and digest. signActivity signs canonical JSON for internal integrity/testing only; it is NOT an interoperable HTTP-signature implementation.
- MemorySocialStore is volatile and single-process. A durable transactional store is required before deployment.
- Actor HTTP routes, WebFinger, shared inbox fan-out, pagination, media, HTML sanitization, remote refresh, durable queues, and cross-server interoperability are not implemented.
- This prototype does not claim complete ActivityPub conformance or production readiness. Independent Fediverse interoperability testing and security review are required.

## Moderation
Supports actor/domain blocks, mutes, reports, report resolution, and optional first-contact approval queues. Unsupported activity types are rejected. Visibility is explicit: public, unlisted, followers, direct.
