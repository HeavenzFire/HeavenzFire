# Hybrid Local–Online Bridge Policy v0.1

**Status:** additive policy prototype; not yet wired into the live inference gateway.

## Goal

Keep the local Sophia/Unified Field runtime authoritative for identity, memory, project state, and offline work while allowing explicitly approved online model and service calls. Connectivity is optional; local operation must remain possible when the network is unavailable.

## What this first slice implements

- hybrid-bridge-policy.cjs provides a fail-closed policy gate for local and online provider adapters.
- Local providers must use loopback endpoints (localhost, 127.0.0.1, or ::1).
- Online providers must use HTTPS, the standard port, and an exact hostname from a configured allowlist.
- Online dispatch is denied in local-only mode.
- Hybrid online dispatch requires an active, unexpired, exact consent grant matching subject, provider, action, purpose, and every requested data class.
- Wildcards and implicit grants are rejected.
- A local audit callback is mandatory and runs before the adapter. If audit recording fails, dispatch is blocked.
- Audit events contain routing and policy metadata only; they never contain prompt text, file contents, or credential values.
- Credential references are environment-variable names only. The module does not read, persist, or log secret values.
- Provider failure does not silently switch providers.

## Important limits

This module is a policy helper, not an OS sandbox or network firewall. A provider adapter is trusted code and could ignore the supplied endpoint or make additional requests. Before production use, wire every provider call through this gate, review each adapter, enforce outbound network restrictions at the host firewall, and test actual network traffic. Data-class labels are caller declarations; this module does not inspect or redact payload contents. Consent grants need authenticated creation, secure local persistence, revocation handling, and a user-visible approval interface before production.

The module makes no network calls itself and is not yet connected to the running Digital Brain or Avatar Body. Do not report the hybrid bridge as deployed until those integrations and end-to-end tests pass.

## Test

From the repository root:

    node --test .\UnifiedField\InferenceFabric\hybrid-bridge-policy.test.cjs

## Next integration gates

1. Review and test the existing local inference fabric and Digital Brain routes.
2. Add a user-controlled consent store with revocation and expiry.
3. Adapt local Ollama/llama.cpp routes without changing their current behavior.
4. Add one online provider adapter using an explicit endpoint allowlist and secret-manager reference.
5. Add offline/online transition, blocked-egress, and redaction tests.
6. Verify outbound traffic at the Windows firewall and packet/log level.
7. Integrate Sophia's local identity/memory only through documented, read-only adapters first.
8. Publish a reviewed feature branch or pull request; never publish private Atlas indexes, Muse exports, credentials, or runtime data.
## Provider adapters

- hybrid-provider-adapters.cjs includes an Ollama adapter restricted to loopback and an OpenAI-compatible adapter restricted to HTTPS.
- Online credentials are loaded at call time from a named environment variable; secret values are never written to provider configuration or audit events.
- Both adapters disable redirects, enforce request timeouts, cap response sizes, and avoid returning raw provider error bodies.
- These adapters must be invoked through HybridBridgePolicy. They are not a substitute for host firewall rules or independent adapter review.

The adapter tests use injected fetch implementations and synthetic responses; they do not contact an online provider or prove a real account connection.

## Local Digital Brain gateway adapter

createLocalOpenAICompatibleAdapter supports the existing loopback OpenAI-compatible inference route (for example, a base endpoint at http://127.0.0.1:11800/v1). It sends no Authorization header and rejects non-loopback destinations. It is a transport adapter only; the local inference service must be healthy and its model must be available before this route can be considered operational.
