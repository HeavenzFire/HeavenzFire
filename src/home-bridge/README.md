# Agent 59 — Home Bridge

Local-only Home Assistant adapter for HeavenzFire. This package separates device state reads from physical actuation.

## Security contract

- The Home Assistant base URL must use a literal loopback, RFC1918, IPv6 loopback or IPv6 ULA address. DNS names and public addresses are rejected to prevent cloud routing and DNS rebinding.
- Plain HTTP is accepted only for loopback. A private-LAN Home Assistant host must use HTTPS so the bearer token is not sent in cleartext across the LAN.
- The bearer token is supplied in memory by the host process. It is never written to configuration, returned by the API, or included in audit records.
- Every entity must be explicitly present in the capability allowlist. Read attributes are separately allowlisted.
- Only services in the built-in per-domain catalogue can be configured. Each entity/service pair is separately allowlisted, and each service-data field has a primitive type, range, or enum schema. Generic service calls, scripts, automations, arbitrary targets, and caller-supplied entity IDs are not exposed.
- Actuation uses a two-step protocol: requestActuation creates a short-lived, one-shot approval; confirmAndExecute invokes the host-provided confirmation callback and only performs the Home Assistant POST when it returns exactly true.
- Approval is consumed before the confirmation callback runs. Declined, expired, replayed, unavailable, and failed confirmations never execute.
- Request IDs are retained in the verified audit history, so replay detection survives process restarts. Pending approvals are process-local and are invalidated by restart.
- Run one bridge writer per audit file; multi-process file locking and log rotation are not implemented.
- Audit events are append-only JSONL records with a SHA-256 hash chain. Startup fails closed on truncated or invalid logs. The chain is tamper-evident, not a defense against an attacker who can rewrite the entire file and recompute every hash. Protect the local filesystem and export signed checkpoints if stronger custody is required.
- HTTP redirects are rejected. Requests have bounded timeouts. Error messages and audit records exclude bearer tokens and raw upstream response bodies.

## Runtime and scope

- Node.js 18 or newer (built-in fetch; no third-party runtime dependencies).
- The host application must provide a trusted local confirmation UI/callback. If no callback is configured, all actuation is denied.
- This is a library adapter, not a running Home Assistant add-on, web server, or automatic device-discovery daemon.
- No live Home Assistant instance was connected and no physical device was actuated during tests.

## Example configuration

See allowlist.example.json for an example device allowlist. The Home Assistant token must be injected at runtime from a local secret store or environment variable; never commit it.

The confirmation callback must display the exact entity, service, and service data to an authenticated local operator. Do not implement it as an unconditional approval.

## API

- createHomeBridge(options): asynchronous initialization; validates the local endpoint and verifies the existing audit chain before returning.
- listDevices(): returns configured entity IDs and capabilities, never the token.
- readState(entityId): returns state plus only configured attributes.
- requestActuation({ entityId, service, serviceData, requestId? }): validates and records a pending request; does not call Home Assistant.
- confirmAndExecute(approvalId): consumes the approval, asks the configured confirmation callback, then executes the exact allowlisted service if approved.
- verifyAudit(): checks the on-disk hash chain.
- close(): clears pending approvals and closes the audit handle.

## Tests

Run:

```sh
node --test src/home-bridge/home-bridge.test.cjs
```

The tests use a mock Home Assistant transport. They verify the policy boundary and audit behavior, not live-device interoperability or physical safety.
