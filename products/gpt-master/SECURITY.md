# GPT Master Privacy and Security Design

**Status:** Requirements baseline. Not a penetration-test report, compliance assessment, certification, or security assurance statement.

## Security objectives

1. Keep inference and user data local unless the user explicitly selects a remote provider.
2. Prevent unapproved browser, filesystem, repository, network, and publication actions.
3. Make security decisions fail closed and explain denials.
4. Preserve evidence without collecting unrelated user content.
5. Make data retention, export, deletion, and synchronization owner-controlled.
6. Avoid telemetry, analytics, tracking, and hidden third-party egress.

## Threat model

Assets include prompts, conversation history, local memory, provider credentials, repository content, browser context, generated files, task state, and approval records.

Trust boundaries include:
- Chrome extension to loopback gateway;
- gateway to inference backends;
- orchestrator to workers;
- browser automation to websites;
- local device to optional sync peers;
- local platform to explicitly selected remote model APIs.

Threat scenarios to test include unauthorized local requests, DNS rebinding and SSRF, prompt injection in untrusted page/repository content, over-broad extension permissions, malicious model output, replayed approvals, task duplication after reconnect, corrupted ledger events, provider fallback without consent, secret leakage, and supply-chain compromise.

## Mandatory controls

### Extension
- Manifest V3; strict extension-page Content Security Policy; no remote executable code.
- Minimal permissions; no broad host access by default.
- No content script by default.
- Explicit user gesture before page capture, page interaction, or sharing selected context.
- Display the destination, data category, and action before consequential operations.
- Treat page text, model output, repository content, and tool output as untrusted data, never as policy instructions.

### Local gateway
- Bind to loopback only for local mode.
- Authenticate extension-to-gateway requests using a pairing flow and short-lived, revocable credentials; do not rely on CORS as authentication.
- Validate Origin/Host and reject unexpected origins; protect against DNS rebinding and cross-site request forgery.
- Validate request schemas and size limits; bounded timeouts and concurrency.
- No arbitrary URL fetch or provider endpoint supplied directly by model output.
- Provider credentials remain server-side and are loaded from OS-protected storage or environment at runtime; never returned by health or model-list routes.
- Remote provider use requires explicit per-provider enablement and a clear data-transfer warning.

### Orchestration and approvals
- Approval is bound to the exact action, target, arguments digest, task ID, requester, expiry, and one-time nonce.
- Expired, replayed, mismatched, missing, or revoked approvals are denied.
- Separate proposal, approval, execution, and verification identities.
- Owner override is explicit and auditable; the kill switch remains owner-controlled.
- Tool execution uses allowlisted capabilities, scoped paths, and bounded resources.
- No automatic merge, public post, external send, purchase, deletion, or account-setting change.

### Evidence and memory
- Hash-chain events with canonical serialization, sequence number, previous hash, schema version, and integrity verification.
- Cryptographic integrity is not the same as authenticity; signed actor identity is required for attribution.
- Store only necessary task metadata; redact secrets and minimize page content.
- Encryption at rest with OS-backed key protection; no hard-coded keys.
- User-controlled retention and export; deletion must cover derived indexes and sync copies.
- Sync is opt-in and conflict-preserving.

### Supply chain and release
- Pin dependencies and record lockfile hashes.
- Scan dependencies and build artifacts.
- Reproducible build/package instructions.
- CI on exact branch HEAD; retain logs and artifact checksums.
- Independent review for authentication, permission scope, injection resistance, and update integrity.
- No public release until explicit owner approval.

## UK public-sector and CNI readiness

Treat UK Government/CNI as a high-assurance target, not an achieved status. Map design and evidence to the NCSC Cyber Assessment Framework (CAF) v4 outcomes, supply-chain risk, incident detection, recovery, and secure-by-design software guidance. CAF is an outcomes-based assessment framework, not a certification or NCSC endorsement. Any deployment must have its own scoped risk assessment, data-protection analysis, threat model, operational ownership, independent assurance, and sector/regulator review.

Relevant public references:
- NCSC Cyber Assessment Framework: https://www.ncsc.gov.uk/collection/cyber-assessment-framework
- NCSC Software Security Code of Practice implementation guidance: https://www.ncsc.gov.uk/collection/software-security-code-of-practice-implementation-guidance
- UK Data Protection Act 2018, section 57 (data protection by design and default): https://www.legislation.gov.uk/ukpga/2018/12/section/57

## Release-blocking security tests

- Non-loopback bind is rejected in local mode.
- Unpaired and revoked clients cannot call protected routes.
- Origin/Host mismatch and DNS-rebinding cases are rejected.
- Remote provider remains disabled until explicit opt-in.
- Local-only mode makes zero remote requests.
- Prompt injection cannot grant tools or override policy.
- Expired/replayed/mismatched approvals fail closed.
- Path traversal and symlink escapes are rejected.
- Ledger tampering and sequence/hash mismatch are detected.
- Queue replay is idempotent; conflicting updates are retained.
- Secret scanning finds no credentials in source, logs, artifacts, or screenshots.
- Extension package contains no remote executable code and only approved permissions.

## Claims we must not make yet

Do not claim zero risk, unhackable, NCSC approved, CAF certified, UK Government approved, CNI compliant, penetration tested, independently audited, or superior to all frontier AI systems without the exact scoped evidence and authorization to make those claims.
