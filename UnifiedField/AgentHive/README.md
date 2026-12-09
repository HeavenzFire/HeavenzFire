# Deterministic Agent Hive and MicroSandbox

This increment adds a deterministic role scheduler and a container-backed validation boundary. It does not claim that planning creates live processes or that model output is trusted.

## Agent Hive

- Reuses the canonical 16-role dependency DAG and deterministic backend planner.
- Requires explicit approval ID before dispatch.
- Derives stable run/task IDs from the goal and deterministic plan.
- Bounds concurrency by requested parallelism, configured limit, and healthy backend capacity.
- Blocks dependent roles after prerequisite failure.
- Marks every model output unverified; reports remain `REVIEW_REQUIRED`.
- Remote backends remain disabled unless the deployment explicitly opts in.

Every role dispatch now requires a task-bound ternary admission decision; missing, denied, or abstaining decisions block execution. The cloud runner requires explicit autonomy enablement, an explicitly clear kill switch, configured resource budgets, and a PeerLink worker-isolation operator attestation. These controls fail closed. See [enterprise admission controls](./CLOUD-AGENT-HIVE-SETUP.md#enterprise-admission-controls-fail-closed).\n\nA role worker is a bounded inference task, not a persistent autonomous process. The manually dispatched cloud workflow uses GitHub-hosted ephemeral runners, joins the private tailnet, reads the PeerLink hub's online-worker count, and caps concurrent role tasks at the configured limit and available peer capacity. With one online peer it runs sequentially; multiple healthy inference peers permit bounded parallel dispatch. It requires the repository secrets `HF_PEERLINK_URL`, `HF_PEERLINK_TOKEN`, `TS_OAUTH_CLIENT_ID`, and `TS_OAUTH_SECRET`, plus a narrowly scoped Tailscale grant. The workflow stores only redacted role metadata and output hashes as its evidence artifact.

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
