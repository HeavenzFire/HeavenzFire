# Sovereign Suite Security Contract

## Threat model

Protect against network observers, malicious or compromised sync relays, stolen storage media, untrusted imported files, accidental destructive sync, and unauthorized local processes to the extent supported by the host OS.

Out of scope unless separately engineered: a compromised operating system, malware running as the logged-in user, keylogger/screen capture, coercion, provider-side plaintext exposure from ordinary IMAP/SMTP/CalDAV, and metadata leakage inherent in protocol endpoints.

## Security invariants

- No telemetry, analytics SDKs, tracking pixels, advertising identifiers, remote crash uploads, or silent update checks.
- Network destinations are explicit and inspectable. No phone-home endpoint is required for core operation.
- Loopback-only local APIs by default; validate Origin/Host, authenticate requests, defend against DNS rebinding, and use CSRF protection for browser sessions.
- TLS certificate validation is mandatory. No silent plaintext fallback.
- Secrets are stored in OS keyrings where available; headless deployments use a documented secret provider with restrictive permissions.
- Root keys are generated locally using a cryptographically secure random source. Never derive encryption keys directly from passwords without a memory-hard KDF and unique salt.
- Use a reviewed AEAD construction from a maintained cryptographic library. Do not design custom cryptography.
- Separate authentication keys, signing keys, and content-encryption keys. Support rotation and revocation.
- Logs contain event IDs and error classes, not message bodies, document contents, filenames, access tokens, or keys.
- Imported content is untrusted: parse with resource limits, sanitize rendered HTML, reject path traversal, and avoid automatic macro/script execution.

## Key custody and recovery

- The user controls the recovery secret and can export a recovery package.
- Device enrollment is explicit and displays the device identity and requested scopes.
- Revocation prevents future sync; it cannot erase data already copied to a device.
- Recovery-key loss may make encrypted data unrecoverable. State this plainly and test the recovery workflow.
- Key rotation must version wrapped keys and retain old versions only as required to decrypt retained data.

## Updates and supply chain

- Self-hosted installs can pin a release and disable automatic update checks.
- Update packages are signed; verify signatures and hashes before installation.
- Provide reproducible build metadata and an SBOM for release artifacts.
- Pin dependencies and CI actions; review transitive dependencies and license obligations.
- Updates never silently migrate or delete user data. Back up first, show migration impact, and provide rollback where feasible.

## Privacy verification

Release tests must inspect outbound DNS/network requests in an isolated environment and fail on undeclared destinations. Build-time scans must detect analytics/telemetry packages and tracking endpoints. A clean test run is not proof of zero telemetry in every deployment; publish the exact test scope and limitations.

## Incident and data-loss handling

- Preserve a local operation journal and immutable object versions.
- Quarantine corrupt or suspicious imported objects.
- Offer restore-to-new-location before in-place recovery.
- Record sync divergence and key errors without logging content.
- Provide a documented security contact and responsible disclosure process.
