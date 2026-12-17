# The HeavenzFire Way — reference architecture

Status: branch design plus bounded reference implementation. Not a production integration or complete-system proof.

## Invariants
- Every privileged operation is represented by a canonical request and evidence digest.
- Only exact ternary +1 from the proof gate may create a durable outbox command. 0 never executes; -1 never executes.
- Life/safety, human dignity, verified consent, non-extractive purpose and zero-telemetry-by-default are executable policy inputs. Efficiency, growth and revenue cannot override them.
- Local/offline operation is the design default. A sync adapter is not implemented; any future sync must be a separately scoped privileged operation requiring explicit verified consent through the same gate.
- Industry packs are untrusted adapters: they declare assets, trust boundaries, permissions, threat model, dependencies, and proof boundary. They cannot replace the gate, coordinator, verifier or replay store.
- Sophia MV3 package defines a local client boundary; a strict coordinator message JSON Schema now specifies nonce, sequence, freshness, subject/action, payload digest and attestation reference. Transport is not wired yet. Privileged tab activation is gated and currently abstains because no proof provider is configured. The extension has no broad host access and no telemetry path.

## Components and boundaries
Ternary proof gate -> coordinator -> SQLite replay ledger -> independent checkpoint -> transactional outbox -> industry adapter -> OS/external system. User/UI/API, models, MCP/plugins, browser workers and async queues are untrusted ingress. Each boundary requires canonical message validation, provenance, digest, freshness and replay checks.

## Service worker
No persistent background page or in-memory authorization state. Replay state lives in IndexedDB. Worker termination/restart must not clear nonce history. Missing/corrupt IndexedDB state yields ABSTAIN. No production trust root is configured, so production attestation is unavailable and the extension abstains.

## Zero telemetry
No analytics, trackers, remote logging, phone-home or network request code is included in the Sophia package. No host permissions are declared. Static tests scan for network APIs and remote code. This is source-surface evidence, not proof against browser-level traffic or a compromised browser.

## Industry pack contract
Each pack supplies pack ID/version, industry, assets, trust boundaries, threat-model path, permissions, required evidence, side-effect adapters, dependencies, proof-boundary path and tests. The schema artifact defines the expected pack contract. A runtime pack loader/validator and undeclared-permission enforcement are not implemented yet. A pack declaration does not grant authority.

## Known gaps
Legacy APIs have not all been rewired; Sophia-to-coordinator transport is not implemented; industry-pack runtime validation is not implemented; production signature/trust-root lifecycle is not configured; checkpoint fixture is not a production monotonic anchor; SQLite guarantees are limited to supported local shared-database semantics; outbox is not atomic with arbitrary external effects; no formal proof, complete call-graph proof, Chrome runtime test or independent security assessment exists.
