# HeavenzFire IOT-6: Offline/Online Hybrid Sync + Ledger

Protocol: `heavenzfire.event.v1`. This package is an offline-first reference implementation for devices and origins explicitly owned/authorized by the operator.

## Guarantees and boundaries

- Immutable, versioned event envelope with per-device monotonic counter.
- Deterministic LWW-register CRDT; total order is (counter, deviceId). This is a simple register CRDT, not a general-purpose multi-value document CRDT.
- Event-ID deduplication; conflicting reuse of an ID is rejected.
- Durable browser outbox adapter via IndexedDB and an in-memory adapter for tests.
- Store-forward sends only pending events; only server-accepted IDs are acknowledged.
- Hash-linked append-only ledger detects modification/reordering in the retained chain.
- Egress is deny-by-default. A network transport must be explicitly constructed with exact allowed origins. HTTPS is required except loopback development.
- Same-origin service worker caches a minimal shell and signals the app when background sync is available. It does not autonomously contact a server.

## Event envelope

```json
{
  "schema": "heavenzfire.event.v1",
  "eventId": "sensor-a:42",
  "deviceId": "sensor-a",
  "counter": 42,
  "timestamp": "2026-12-14T12:00:00.000Z",
  "kind": "register.set",
  "key": "room.temperature",
  "value": 21.5,
  "clock": { "counter": 42, "deviceId": "sensor-a" }
}
```

## Run tests

```sh
node --test packages/iot-sync/test/iot-sync.test.mjs
```

## Integration

Create the IndexedDB store in the browser, enqueue locally created events, then inject an allowlisted transport and explicit endpoint when connectivity and authorization are available. The remote endpoint must authenticate device identity, validate schema/authorization, deduplicate event IDs, and return `{ "acceptedEventIds": [] }`. Do not treat a successful HTTP response as proof of durable remote commit unless the server contract guarantees it.

## Honest limitations

- LWW can discard concurrent writes; use an observed-remove set, PN-counter, or multi-value register for data types needing different semantics.
- Hash chaining is tamper-evident only relative to a trusted checkpoint; it is not signed, encrypted, or externally anchored.
- This code does not implement device enrollment, key rotation, server-side consensus, end-to-end encryption, or production IndexedDB migration policy.
- Browser Background Sync is optional and inconsistently supported. The service worker notifies open clients; the application performs authenticated sync.
- No test here proves deployment on a Zach-owned origin or physical device. Those require operator-controlled deployment and device validation.
