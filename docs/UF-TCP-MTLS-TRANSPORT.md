# UF-TCP mutual-TLS transport and isolated netem lab

## Transport contract

`UnifiedField/QuantumLab/uf-tcp-transport.cjs` provides an actual Node.js TLS-over-TCP transport for UF-TCP messages.

- TLS 1.2 or newer; mutual certificate authentication is mandatory.
- The server requests and validates a client certificate against its configured CA.
- Server startup requires an explicit synchronous `authorizePeer` callback; a CA-valid certificate is not sufficient unless the callback allowlists its identity/fingerprint.
- The client validates the server certificate and hostname against its configured CA.
- ALPN is fixed to `htas/1`.
- Frames use a 4-byte unsigned big-endian length followed by UTF-8 JSON.
- Default frame limit is 1 MiB; hard maximum is 8 MiB.
- The server defaults to `127.0.0.1`; binding to another interface must be an explicit caller choice.
- The server enforces handshake and idle timeouts and caps concurrent connections.
- Optional `onTlsError` and `onProtocolError` callbacks receive bounded error codes for audit logging; raw exception details are not sent to peers.
- Optional `onPeerRejected` reports a non-allowlisted certificate fingerprint without exposing raw TLS errors.
- Malformed JSON, oversized frames, missing client certificates, untrusted certificates, and unsupported ALPN are rejected.
- Handler exceptions return a bounded `handler_error`; exception details are not sent to the peer.

The handler receives the authenticated peer certificate fingerprint and identity fields. It MUST still verify the UF-TCP Ed25519 task/result attestations with `uf-tcp-ed25519.cjs`. mTLS authenticates the transport peer; it does not prove that a worker computed a correct result.

## Local verification

Run:

```powershell
node --test UnifiedField/QuantumLab/uf-tcp-transport.test.cjs
```

The tests create short-lived CA, server, and client certificates in the OS temporary directory using OpenSSL, then delete them. No test private key is committed to the repository.

These tests use real TLS sockets on loopback. They do **not** establish WAN performance, multi-host resilience, QUIC support, or production PKI readiness.

## Isolated Linux `tc netem` testing

`scripts/tc-netem-lab.sh` only accepts interface names beginning with `veth` or `htas`. It requires the explicit environment flag `HTAS_NETEM_LAB=1`, an explicit `--apply`, and a default `noqueue` root qdisc. It refuses to replace an existing non-default qdisc and refuses to restore a qdisc it did not create. It also verifies the kernel reports the interface kind as `veth`; a matching interface name alone is not sufficient.

Create an isolated veth pair in a disposable Linux test namespace or VM. Do not use a physical NIC, the production interface, loopback, or a shared host interface.

Example after creating and bringing up a dedicated `veth-htas0` interface:

```bash
HTAS_NETEM_LAB=1 bash scripts/tc-netem-lab.sh veth-htas0 mild --apply
# Run the TCP client/server workload against the isolated lab.
HTAS_NETEM_LAB=1 bash scripts/tc-netem-lab.sh veth-htas0 mild --restore
```

Profiles:
- `mild`: 5% packet loss, 20 ms delay, 5 ms jitter, 1% reordering.
- `severe`: 15% packet loss, 80 ms delay, 30 ms jitter, 5% reordering.

Apply impairment on both veth ends if bidirectional impairment is required. Always restore the qdisc after the run. The script does not create interfaces or automatically run a benchmark.

## Evidence boundary

A loopback TLS test is real TCP/TLS, but it is not a multi-host test. A `tc netem` run on a dedicated veth pair is a controlled local network-fault test, but it is still not a geographically distributed deployment. Multi-host claims require independent hosts, their own trust configuration, actual routed packets, recorded impairment settings, and raw p50/p99/retry/verification results. QUIC remains unimplemented.
