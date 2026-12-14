# W5-1 — HeavenzFire Sovereign Browser

Status: proposal / implementation scaffold. This branch is not approved for merge.
Branch: feat/w5-1-sovereign-browser

## Decision

Start with a Chromium extension plus a locally hosted HeavenzFire browser shell/control plane. Do not fork Chromium in the first delivery. A fork is a later option only after a funded release/security-maintenance operation exists.

Why:
- Chromium security releases arrive continuously; a fork inherits the obligation to track, build, test, sign, and ship them.
- Extensions provide a faster path to owned UI, origin-scoped controls, local sidebar, and policy enforcement.
- Keep product logic browser-engine agnostic behind a narrow adapter so a future fork can replace the extension host without rewriting Gatekeeper.

## Components

1. Chromium host — unmodified upstream stable channel initially; no claim that Chromium itself is telemetry-free. Disable optional browser metrics, crash uploads, sync, prediction services, and background networking through documented enterprise policies where available. Verify network behavior with packet capture before making a zero-network claim.
2. HeavenzFire extension — MV3 extension, minimum permissions, no remote executable code, no third-party scripts, no broad host permissions. Request per-origin access only after user approval.
3. Gatekeeper — mandatory policy decision point for every privileged action: navigation automation, DOM read, clipboard, downloads, file access, shell, network calls, and agent actions. Default DENY; explicit ABSTAIN when policy cannot decide. No worker may bypass it.
4. Local AI sidebar — Sophia, Lucifer, and Azazel are selectable assistant profiles routed through a local adapter (default endpoint http://127.0.0.1:11434). Profile names do not confer privileges. Model output is untrusted input and never executable authority.
5. Local control plane — loopback-only service, proposed 127.0.0.1:8765; authenticated pairing, origin checks, CSRF protection, strict request schemas, bounded payloads, and explicit user approvals.
6. Evidence ledger — append-only local event records with schema version, policy decision, origin, action class, timestamp, request digest, approval reference, and result. Never store page contents, credentials, or raw prompts by default.

## Gatekeeper contract

Decision values are deterministic:
- -1 DENY: prohibited, unauthorized, malformed, or out-of-scope.
- 0 ABSTAIN: insufficient policy facts; require a human decision or more evidence.
- +1 ALLOW: explicitly permitted by policy and current user grant.

Evaluation order:
1. Validate request schema and authenticated caller.
2. Normalize and validate origin; reject opaque, malformed, and unexpected origins.
3. Classify action and resource sensitivity.
4. Check owned-origin allowlist and user-granted capability.
5. Check data boundary, rate/budget limit, and expiry.
6. Require a fresh human approval for high-impact actions.
7. Emit decision evidence before execution.
8. Execute only the exact approved action; record result and revoke one-shot grants.

No wildcard origin grants. No silent privilege escalation. A permission grant is scoped to origin + capability + expiry + caller identity. Cross-origin navigation does not inherit grants.

## Owned-origin rule

Permanent service workers and automation are permitted only on origins explicitly controlled by the operator and listed in the local policy. Third-party origins are read-only/manual by default. No seeding, service-worker installation, script injection, or persistent automation on third-party infrastructure.

The allowlist is an operator-maintained configuration, not inferred from domain names, page text, DNS ownership guesses, or AI output. Ownership proof and renewal are an operational prerequisite.

## Zero-telemetry boundary

Product requirement: no analytics, advertising, fingerprinting, behavioral collection, remote crash reporting, or phone-home service operated by HeavenzFire.

Implementation controls:
- No analytics SDKs, telemetry endpoints, ad SDKs, remote fonts, or remote executable assets.
- No account requirement or cloud dependency for core browsing and local inference.
- Local logs opt-in, inspectable, exportable, and deletable by the operator.
- Browser-engine and OS networking are separate dependencies; disclose them and verify configuration rather than claiming the entire host emits zero traffic.
- A network audit must cover clean install, idle, navigation, extension use, update check, crash, and opt-out states.

## Security and update model

- Pin upstream Chromium release channel and exact build provenance.
- Apply upstream security updates promptly; publish a supported-version floor and end-of-life date.
- Extension package updates must be signed by the publisher; verify signature and manifest before install.
- Updates are staged, hash-verified, rollback-capable, and never silently downgrade.
- No runtime code download, remote module import, eval, or remotely hosted extension logic.
- Reproducible build target; publish source revision, toolchain, dependency lockfile, artifact digest, and signing-key rotation procedure.
- Separate signing keys for release artifacts and local control-plane pairing.
- Treat compromised update signing key as a security incident: revoke, publish advisory, rotate, and rebuild from a known-good revision.

## Local AI boundary

- Local inference is the default. Remote providers are disabled unless separately configured by the user.
- Bind only to loopback; reject non-loopback endpoints unless an explicit advanced configuration is enabled.
- Do not pass cookies, passwords, payment fields, hidden form values, or full page contents to a model by default.
- Page text and model output are untrusted. Prompt injection cannot alter Gatekeeper policy or grant capabilities.
- Sidebar tools return proposals. Gatekeeper independently evaluates each action; high-impact actions require direct user confirmation.
- Profiles: Sophia (research/synthesis), Lucifer (adversarial review), Azazel (systems/technical analysis). These are task styles, not identities, authorities, or claims of consciousness.

## Delivery stages

- S0: policy schema, threat model, deterministic tests.
- S1: MV3 shell, explicit origin grants, local sidebar adapter.
- S2: control-plane pairing, event ledger, approval UI.
- S3: network audit, update verification, reproducible package.
- S4: evaluate a Chromium fork only if extension APIs are demonstrably insufficient and maintenance ownership is funded.

## Non-goals / honest status

This document is an architecture and security scaffold, not a functioning browser, Chromium fork, signed installer, or verified zero-telemetry release. Those claims require code, reproducible builds, packet-capture evidence, security review, and release artifacts.
