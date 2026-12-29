# HeavenzFire Native Core — Foundation Slice

A dependency-free Node.js foundation built only on Node.js standard-library modules. No network calls, model providers, paid APIs, third-party packages, shell execution, or external services are used.

## Included primitives

- **Canonical data and cryptography:** recursive key ordering, cycle/undefined/non-finite rejection, SHA-256, and deep freezing.
- **Append-only evidence ledger:** sequence-numbered JSONL records with previous-hash links, event hashes, fsync on append, and full-chain verification. The file API is single-writer; multi-process locking/transactions are not claimed.
- **Capability policy:** explicit grants, deny-by-default authorization, policy integrity hashes, and optional expiry. This is an authorization primitive, not an OS sandbox.
- **Sequential scheduler:** concurrency fixed at one, FIFO execution, isolated task failures, and observable counters. It runs trusted in-process functions; it is not a secure code-execution sandbox.

## Run tests

```sh
node --test UnifiedField/NativeCore/native-core.test.cjs
```

## Deliberate boundaries

This slice does not implement process isolation, cryptographic identity/key custody, distributed consensus, multi-writer storage, remote networking, or model inference. Those require separate threat models and verifiable implementations. It does not claim to replace the operating system or Node.js runtime. No actual model inference occurs in this module or its tests.
