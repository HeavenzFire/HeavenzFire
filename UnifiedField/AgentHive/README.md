# Deterministic Agent Hive and MicroSandbox

This increment adds a deterministic role scheduler and a container-backed validation boundary. It does not claim that planning creates live processes or that model output is trusted.

## Agent Hive

- Reuses the canonical 16-role dependency DAG and deterministic backend planner.
- Runs every dispatch through the ternary autonomy admission gate (-1 deny, 0 abstain, +1 allow); missing policy/evidence/safety/isolation/budget context fails closed.
- The risk class is selected from the assigned backend class: local inference is bounded compute; any remote or unknown backend is an external effect. The mapping is checked against a fixed expected class so configuration cannot downgrade remote work.
- Only verified, allowlisted local compute can bypass per-run human approval. Remote inference requires both the existing explicit approval ID and a trusted verifyApproval callback that verifies the exact action and run ID; a caller-provided approval object alone is not trusted.
- Admission policy is snapshotted when the Hive is constructed. Run context must provide verified evidence, known kill-switch state, verified isolation, and aggregate energy/runtime budgets.
- Uses the bounded deterministic event queue for dependency-ready role envelopes; claimed tasks retain dedupe capacity until completion acknowledgement, and backend queue slots are reserved before enqueue to prevent capacity stalls.
- Reports enqueue/claim/acknowledgement counts and verifies the queue drains with no outstanding task envelopes.
- The queue is still in-memory; durable recovery and worker leases remain future stages.
- Derives stable run/task IDs from the goal and deterministic plan.
- Bounds concurrency by requested parallelism, configured limit, and healthy backend capacity.
- Blocks dependent roles after prerequisite failure.
- Marks every model output unverified; reports remain `REVIEW_REQUIRED`.
- Remote backends remain disabled unless the deployment explicitly opts in; when enabled, they remain approval-gated as external effects.

Every role dispatch now requires a task-bound ternary admission decision; missing, denied, or abstaining decisions block execution. The cloud runner requires explicit autonomy enablement, an explicitly clear kill switch, configured resource budgets, and a PeerLink worker-isolation operator attestation. These controls fail closed. See [enterprise admission controls](./CLOUD-AGENT-HIVE-SETUP.md#enterprise-admission-controls-fail-closed).

**Current cloud-runner deployment status:** the checked-in runner uses an ABSTAIN-only admission adapter because no deployment-owned cryptographic evidence, task-scoped approval verifier, or independently verifiable worker-isolation attestation is wired yet. The runner can initialize and prove that remote dispatch is blocked; it cannot execute remote roles. GitHub workflow approval metadata and repository secrets are not substitutes for those proofs. Do not remove this gate to make a workflow green.

A role worker is a bounded inference task, not a persistent autonomous process. The manually dispatched cloud workflow uses GitHub-hosted ephemeral runners, joins the private tailnet, reads the PeerLink hub's online-worker count, and caps concurrent role tasks at the configured limit and available peer capacity. With one online peer it runs sequentially; multiple healthy inference peers permit bounded parallel dispatch. It requires the repository secrets `HF_PEERLINK_URL`, `HF_PEERLINK_TOKEN`, `TS_OAUTH_CLIENT_ID`, and `TS_OAUTH_SECRET`, plus a narrowly scoped Tailscale grant. The workflow stores only redacted role metadata and output hashes as its evidence artifact.

Cloud deployment instructions, required Tailscale policy, and launch procedure: [CLOUD-AGENT-HIVE-SETUP.md](./CLOUD-AGENT-HIVE-SETUP.md).

## MicroSandbox

The MicroSandbox runs only fixed command profiles inside a Docker container pinned by image digest:

- `node-check`: Node syntax checks for selected JavaScript files.
- `node-test`: Node's built-in test runner for selected test files.

The container has no network, a read-only workspace, bounded memory/CPU/PIDs, dropped Linux capabilities, no-new-privileges, and a bounded temporary filesystem. Paths are relative and extension-allowlisted. Symlinks and special files in the workspace are rejected. Credential files, common credential directories, dependency trees, and Git metadata are excluded from the staged workspace before the container mount.

The sandbox is not a general shell, does not install dependencies, does not execute arbitrary model-generated commands, and does not write changes back to the host. The GitHub Actions acceptance job builds the image from a digest-resolved Node base and exercises the real Docker boundary. Code changes still require a separate reviewed patch workflow.

## Configure

Set `HF_MICROSANDBOX_IMAGE` to an immutable registry reference ending in `@sha256:<64 lowercase hex characters>` or a local Docker image ID (`sha256:<64 lowercase hex characters>`). The CI workflow resolves the Node.js base image digest, builds the runner image, and uses its immutable local image ID for execution. Docker must be available to the runner.

## Tests

Run the same unit suite locally:

```sh
node --test UnifiedField/AgentHive/hive.test.cjs UnifiedField/MicroSandbox/docker-sandbox.test.cjs
```

The GitHub Actions workflow additionally builds a digest-resolved Node.js image, captures its immutable local image ID, and executes the tests inside the container through the MicroSandbox. Local unit tests alone do not prove the Docker daemon path.

## Ternary dispatch configuration

createAgentHive now requires a trusted autonomyPolicy at construction. It must allow the two fixed action names agent_hive_local_compute and agent_hive_remote_inference, and map them to compute and external_effect respectively. Do not build this policy from task input. Each run call must supply admissionContext containing evidence, safety, budget, and estimated fields accepted by FieldCore/autonomy-core.cjs. The budget and estimate apply to the whole Hive run, not independently to each role. For remote backends, inject a deployment-owned asynchronous verifyApproval function; it must authenticate the task-scoped approval against a trusted approval source and return the verified { status: 'approved', action, taskId } record. Without that verifier, remote dispatch fails closed. Model outputs remain unverified and reports remain REVIEW_REQUIRED.


## Mandatory identity-bound dispatch

For deployments requiring worker identity, construct `createIdentityDispatchAuthorizer` from `src/identity/dispatch-authorization.cjs` and pass both `authorizeDispatch` and `requireIdentityAuthorization: true` to `createAgentHive`. Hive construction fails if the mandatory authorizer is absent. Each claimed role is held behind the per-role authorizer; abstain, deny, exception, task mismatch, approval mismatch, invalid signature, stale/revoked key, trust-pin mismatch, or replay results in a blocked role and zero invocation for that role.

The identity attestation purpose is `agent-hive-dispatch.v1`. Its signed payload must exactly bind `runId`, `taskId`, `roleId`, `backendId`, `model`, `approvalId` (null for local work), and `goalDigest`. The authorizer resolves a current public manifest and compares its canonical SHA-256 digest to a separately provisioned trust pin before accepting the attestation. The durable nonce store uses atomic exclusive file creation and is suitable only for a single host on a local durable filesystem. It is not a multi-host replay database.

The cloud runner remains intentionally ABSTAIN-only until deployment-owned credential resolution, trust distribution, independent pin provisioning, and shared durable replay protection are supplied. Do not replace this with workflow metadata, a self-reported worker health field, or a boolean approval flag. See [identity dispatch authorization](../../src/identity/README.md#hive-dispatch-authorization) for the wiring contract and remaining production limitations.


Trust-pin configuration may be sourced from `verifySignedTrustBundle` in `src/identity/trust-bundle.cjs`. The bundle must be signed by an independently enrolled Ed25519 root, and `minGeneration` must be read from a separate durable anti-rollback checkpoint. Never trust a bundle's own root key or store the checkpoint only beside the replaceable bundle. This repository supplies the verifier and format, not a production trust-distribution service or protected checkpoint backend.
