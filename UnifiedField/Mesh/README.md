# HeavenzFire Mesh (UnifiedField)

HeavenzFire Mesh is the planned first-party private device/agent network for UnifiedField. It replaces the Tailscale dependency in the product architecture with a HeavenzFire-owned control plane and policy model.

## Security boundary

This project does **not** implement new cryptography or a home-grown VPN protocol. The encrypted data plane must use a maintained WireGuard implementation (kernel WireGuard on supported Linux/Windows platforms, or a maintained userspace implementation where required). The HeavenzFire code owns orchestration, identity lifecycle, authorization, peer discovery, relay policy, observability and integration.

A control-plane service alone is not a VPN. Until a supported tunnel driver is installed, this repository can only report platform readiness; it must not claim that devices are connected or that traffic is encrypted.

## Target architecture

- **Mesh Controller:** device enrollment, node registry, signed identity lifecycle, policy distribution, peer discovery and revocation.
- **Node Agent:** privileged, narrowly scoped adapter that configures the supported WireGuard driver and reports tunnel health.
- **Direct transport:** authenticated peer-to-peer WireGuard sessions where network conditions permit.
- **Relay:** encrypted packet forwarding for peers that cannot establish direct paths. Relay cannot decrypt tunnel payloads.
- **UnifiedField adapters:** PeerLink, InferenceFabric, LocalOrchestrator, MicroFederation and agent workers consume mesh identities and policy.
- **Audit:** append-only enrollment, policy, key-rotation, revocation and connection events with redaction of private key material.

## Phased implementation

1. **Platform discovery (this commit):** detect supported tunnel executables and report readiness without changing routes, installing drivers or opening ports.
2. **Identity and controller:** per-node keypair, proof-of-possession enrollment, short-lived signed node credentials, revocation and persistent registry.
3. **Tunnel agent:** WireGuard configuration generation, least-privilege route management, DNS and fail-closed behavior.
4. **Peer connectivity:** endpoint discovery, NAT traversal/keepalive and encrypted relay fallback.
5. **UnifiedField integration:** service identities and policy-scoped access for PeerLink, workers, sandboxes and cloud runners.
6. **Hardening:** Windows/Linux integration tests, adversarial authorization tests, key rotation, upgrade/rollback and recovery.

## Current status

The current implementation includes a loopback-bind-by-default Mesh Controller for administrative node enrollment, registry listing, revocation, signed heartbeats, and health checks. It does not create a tunnel, install a WireGuard driver, change firewall rules, or alter routes. The control-plane listener is not a VPN or encrypted data plane.

## Preflight

Run the read-only preflight:

```sh
node UnifiedField/Mesh/mesh-preflight.cjs
```

To start the controller, set `HF_MESH_ADMIN_TOKEN` to a unique secret of at least 32 characters, then run:

```sh
node UnifiedField/Mesh/mesh-controller.cjs
```

The default bind is `127.0.0.1:18991`. Override with `HF_MESH_HOST` and `HF_MESH_PORT` only when network exposure is understood and protected. Administrative enrollment/list/revocation routes require `Authorization: Bearer <HF_MESH_ADMIN_TOKEN>`. Node heartbeats require a valid Ed25519 signature, timestamp, and unique nonce. Store the admin token securely; do not commit it or expose the controller publicly without an authenticated transport and access policy.

The JSON report distinguishes installed driver candidates from a usable, configured mesh. A detected executable is not proof that a tunnel is active.

## Non-goals

- Reimplementing WireGuard, Noise, Curve25519, or packet encryption.
- Automatically opening public inbound ports.
- Trusting a node merely because it is on a LAN or knows a shared fleet-wide token.
- Giving every agent unrestricted access to every device or subnet.
