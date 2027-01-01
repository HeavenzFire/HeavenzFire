# HeavenzFire Tool Arsenal — Security-First Activation Contract

Status: branch implementation; not a production activation claim.

## Public meta-router contract

The future meta-router exposes exactly two operations:

1. `discover_tools` — return tool manifests that are present, versioned, and approved.
2. `invoke_tool` — invoke one exact manifest-bound adapter after policy checks.

No direct adapter methods, generic shell, arbitrary URL fetch, or catch-all execution endpoint may be exposed through the meta-router.

## Manifest-before-invocation

Every tool manifest must include:

- stable tool ID and semantic version;
- exact adapter ID and immutable adapter digest;
- JSON input schema, required fields, and additional-property policy;
- capability scope and data classification;
- read/write/destructive risk class;
- timeout, concurrency, and output-size bounds;
- required human approval and approval expiry;
- sandbox profile and egress policy;
- evidence schema and verification procedure.

Invocation is denied when the manifest is absent, stale, malformed, unapproved, or does not match the adapter digest. The Browser Platform MCP transport now enforces a manifest lookup and validates declared argument types before dispatch. The separate workstation MCP still exposes its existing five-tool allowlist and is not yet routed through this meta-router.

## Browser security invariants

- HTTPS-to-HTTP redirects are blocked.
- Redirects are restricted to the exact originating hostname (a deliberately conservative subset of same-host-family behavior; no registrable-domain inference is attempted without a Public Suffix List).
- Every frame and subresource remains subject to the session's exact-origin allowlist. No independent `frameDomains` expansion is introduced.
- Browser actions are throttled to one action per session per 1,500 ms.
- Online browser deployments must additionally run in a pinned, isolated container with network-layer egress denied by default. Application DNS checks are defense in depth, not a substitute for network policy.

## Meta-router module

`meta-router.cjs` exposes exactly `discover_tools` and `invoke_tool`. It accepts a finite manifest registry and a separately supplied adapter registry. Invocation requires an approved, enabled, unexpired manifest, `free_or_owned` cost policy, deny-by-default egress declaration, matching immutable adapter digest, and adapter declarations for pinning and sandbox isolation. The router validates the manifest input schema before calling the adapter.

`adapter-loader.cjs` now verifies the adapter artifact SHA-256 from bytes under a canonical adapter root, rejects path escapes, symlinks and hard-linked artifacts, checks an Ed25519-signed approval over the manifest's security-critical fields, and requires bounded timeout/output limits. It then delegates execution to an injected sandbox host and verifies that host's Ed25519-signed, short-lived attestation for the exact artifact digest, sandbox profile, read-only filesystem, network isolation and deny-egress mode. `createVerifiedMetaRouter` is the intended production construction path and loads only enabled, approved manifests through this loader.

`microsandbox-adapter-host.cjs` now implements the loader's `sandboxHost.start/invoke/close` contract using the existing `UnifiedField/MicroSandbox` fixed profiles. It re-hashes and stages the exact adapter bytes, runs a Docker-isolated syntax preflight, then executes each invocation through the fixed `node-worker` profile with a bounded JSON input/output protocol. It rejects network, writable-filesystem, environment-inheritance, and profile expansion. Its short-lived Ed25519 attestation binds the adapter digest to the immutable Docker image digest and the fixed network-none/read-only-rootfs/cap-drop/no-new-privileges/non-root policy. `microsandbox-meta-router.cjs` constructs the verified two-operation router using this host.

This is an implementation of the host contract, not a claim that ZDH can currently execute Docker. The host's trust root is the configured Docker engine plus the host's Ed25519 signing key; the key must be provisioned and pinned through controlled deployment configuration. The live acceptance workflow now exercises the complete signed approval → adapter digest → MicroSandbox preflight → signed attestation → meta-router invocation path on a GitHub-hosted Linux runner. The default 18-tool catalog remains disabled, and no production approval key or active adapter is configured.

## Existing MicroSandbox integration boundary

The repository already contains `UnifiedField/MicroSandbox`: a Docker runner pinned by immutable image digest, with staged workspaces, credential exclusions, network-disabled containers, read-only root filesystems, dropped Linux capabilities, no-new-privileges, resource limits, and fixed `node-check`, `node-test`, and `node-worker` profiles. It is intentionally a bounded worker/test runner, not a generic plugin or shell executor.

The signed adapter loader's `sandboxHost.start/invoke/close` contract is not yet implemented by MicroSandbox. The safe integration path is a fixed, reviewed adapter-worker entrypoint with a finite handler registry and per-tool JSON schemas, executed through the existing `node-worker` profile. Do not widen MicroSandbox into arbitrary code execution. Browser network actions require a separate explicit egress-gateway policy; they must not be granted unrestricted network access from the sandbox.

The `microsandbox-worker-acceptance.yml` workflow now also runs when Browser Platform files change, so this PR exercises the real Docker isolation acceptance on GitHub-hosted Linux. This does not make Docker available on ZDH: the connected Windows workstation currently has no Docker CLI, and its local live-container smoke test remains NOT RUN. The local MicroSandbox policy/worker unit tests passed 15/15 on the base worktree; they are not evidence for this PR's latest commit.


## Current disabled catalog

`tool-catalog.cjs` statically catalogs the 18 existing tools found in the inspected workstation MCP (5) and Browser Platform MCP (13). All 18 are discoverable through the meta-router but are deliberately `enabled: false`, `approved: false`, and have no adapter digest. Thus discovery is available; meta-router invocation is denied for every catalog entry until its adapter is independently pinned, digest-verified, sandboxed, and explicitly approved. The two source MCP services remain separate existing surfaces; this catalog does not claim they have been unified behind the meta-router.

## MCP aggregators

Any MCP aggregator added later must be:

- pinned to an immutable image/package digest and reviewed version;
- run in a dedicated unprivileged sandbox with no host socket, host filesystem, or ambient credentials;
- configured with default-deny outbound network policy and explicit per-adapter destination exceptions;
- limited to the exact manifests it is authorized to expose;
- tested for prompt injection, tool confusion, SSRF, path traversal, redirect downgrade, credential exfiltration, and output poisoning.

Do not enable an aggregator merely because it can discover another MCP server.

## Adapter execution

`adapter_run` is intentionally not advertised or callable. It requires a separate threat-model and code review covering executable scope, argument validation, environment inheritance, filesystem access, process lifetime, network egress, cancellation, audit receipts, and human approval. It must not be added as a shortcut around `discover_tools` and `invoke_tool`.

## Result normalization

MCP adapters must return a valid `content` array. `normalizeToolResult` preserves valid content and `tool_content_fallback` creates a text fallback when an adapter returns structured data without content. Error results remain errors; normalization must not turn failed execution into success.

## Cost and activation boundary

Use only free or user-owned runtimes and infrastructure. No paid inference API, hosted agent service, metered browser provider, or unapproved cloud resource. No secrets in manifests, source, logs, or receipts.

## Evidence ladder

Report counts separately at each rung:

`listed → manifested → authorized → invoked → completed → verified`

A tool appearing in discovery is only listed. A manifest is not authorization. An invocation is not completion. Completion is not verification. Each verified tool must cite the exact manifest digest, adapter digest, test/run identity, terminal status, and evidence artifact. Unknown or missing evidence remains UNKNOWN / NOT RUN.

## Signed adapter activation requirements

- Approval signatures use Ed25519 over a canonical serialization of the tool ID, version, adapter ID/path/digest, input schema, scopes, risk, expiry, cost policy, sandbox profile, timeout/output limits, enabled/approved state, and egress policy.
- Adapter bytes are SHA-256 hashed from the file under the configured adapter root before the sandbox host is asked to start them.
- Adapter paths must remain beneath the canonical root; symlinks, hard links, non-regular files, oversized artifacts, and digest mismatches are rejected.
- The sandbox host must return a short-lived Ed25519-signed attestation binding the exact adapter digest to a pinned Docker image digest, fixed isolation-policy identifier, named sandbox profile, read-only filesystem, deny-egress mode, and network isolation.
- Runtime limits are bounded by manifest timeout and output-byte ceilings.
- The sandbox host implementation, its public-key pin, container/OS policy, and deployment-time enforcement remain external requirements. Unit tests use a fake host and do not count as real sandbox verification.


## Current scope

This slice modifies the Browser Platform security and MCP transport only. The local HeavenzFire bridge was unavailable during this session, so workstation runtime health, local inventory, and local tests remain NOT VERIFIED. No deployment, aggregator launch, shell enablement, merge, or main-branch write is authorized by this document.
