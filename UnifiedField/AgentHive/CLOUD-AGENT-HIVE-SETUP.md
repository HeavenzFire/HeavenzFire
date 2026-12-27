# Cloud Agent Hive deployment

The Cloud Agent Hive is an on-demand GitHub Actions coordinator. GitHub supplies an ephemeral Ubuntu runner; the runner reaches the PeerLink hub over private Tailscale HTTPS; PeerLink dispatches role inference tasks to connected workers. It is not an always-on cloud service and does not expose the local inference fabric to the public internet.

## ZDH requirements

1. Keep the PeerLink hub bound to loopback at `127.0.0.1:18990`.
2. Keep the PeerLink worker connected and configured to use the unified inference fabric at `http://127.0.0.1:11820`.
3. Install and authenticate Tailscale on ZDH. The Tailscale CLI must be available in the operator shell.
4. Publish only the PeerLink hub through Tailscale Serve:

   ```powershell
   tailscale serve --bg http://127.0.0.1:18990
   tailscale serve status
   ```

5. Record the HTTPS MagicDNS URL shown by Serve. Do not publish ports 11820, 11801, 11434, or the worker endpoints.

## Tailscale access policy

Create an OAuth client that can tag GitHub-hosted runners as `tag:github-actions`. Configure a narrow ACL/grant allowing that tag to reach only ZDH's Tailscale Serve HTTPS endpoint on TCP 443. Do not grant the runner general access to the tailnet or the local inference ports.

## GitHub repository configuration

In Settings → Secrets and variables → Actions, add these repository secrets:

- `HF_PEERLINK_URL`: the exact HTTPS Tailscale Serve origin, ending in `/`.
- `HF_PEERLINK_TOKEN`: the PeerLink controller bearer token (minimum 32 characters).
- `TS_OAUTH_CLIENT_ID`: Tailscale OAuth client ID.
- `TS_OAUTH_SECRET`: Tailscale OAuth client secret.

Optional repository variable:

- `HF_PEERLINK_MODEL`: a model alias available to the connected PeerLink worker; default `heavenzfire-fast`.

Never commit or paste the token or OAuth secret into source files, issue comments, workflow inputs, or logs.

## Launch procedure

1. Open GitHub → Actions → **HeavenzFire Cloud Agent Hive**.
2. Choose **Run workflow** and enter a bounded goal (up to 4,000 characters).
3. Set `max_parallel` to the desired ceiling (1–16).
4. Set `approve_execution=true` only after reviewing the goal.
5. The runner validates the secret configuration, joins the tailnet, checks the PeerLink hub's online-worker count, and caps actual concurrency to the smaller of the configured limit and online peers.
6. The deterministic Hive assigns stable role/task IDs, follows the canonical 16-role dependency DAG, and dispatches bounded inference tasks.
7. The MicroSandbox runs its fixed Node regression suite in a network-disabled, read-only Docker container. The run fails if that acceptance test fails.
8. Download the seven-day evidence artifact. It contains role states, assignment metadata, output hashes, and sandbox status—not raw model output.

## Trust and execution boundary

- One online inference peer means effective parallelism is one; sixteen roles will execute sequentially. More online peers permit bounded concurrency up to the configured limit.
- PeerLink health counts online peers, not independent reasoning quality. Workers must advertise the inference capability and have a working local model.
- Model output remains unverified. The report is `REVIEW_REQUIRED`; successful transport and role completion are not proof that findings are correct.
- Agents cannot run arbitrary shell commands, browse the internet, edit repository files, merge pull requests, or deploy code.
- MicroSandbox only runs fixed syntax/test profiles. It does not install dependencies, use the network, or write results back to the host.
- Cloud execution is not available until Tailscale Serve and the four repository secrets are configured. A healthy loopback PeerLink hub alone is not remotely reachable from GitHub-hosted runners.


## Enterprise admission controls (fail closed)

The dispatch path now calls the shared ternary autonomy admission policy for
**each role task** immediately before invoking a worker. An absent gate,
abstention, denial, task-ID mismatch, or approval-ID mismatch blocks dispatch.
The existing run-level human approval remains required.

Configure these GitHub Actions repository variables before expecting a cloud
run to dispatch:

- `HF_AUTONOMY_ENABLED=true`
- `HF_AUTONOMY_KILL_SWITCH=false` (set to `true` to stop dispatch; unset/unknown also blocks)
- `HF_CLOUD_REMAINING_ENERGY_WH`: operator-maintained remaining energy budget
- `HF_CLOUD_ROLE_ESTIMATED_ENERGY_WH`: conservative per-role energy estimate
- `HF_CLOUD_REMAINING_RUNTIME_MS`: remaining run-time budget
- `HF_CLOUD_ROLE_ESTIMATED_RUNTIME_MS`: conservative per-role runtime estimate

On the PeerLink hub host, set
`HF_PEERLINK_WORKER_ISOLATION_ATTESTED=true` only after verifying that worker
processes are restricted to the intended inference-only boundary, have no
shell/command capability, and cannot access controller secrets or files. The
hub exposes this operator attestation on `/health`; it is **not** a
cryptographically verified remote attestation. Without it, the policy abstains
and no role task is dispatched.

These budget values are configuration inputs, not measured telemetry. Do not
treat them as calibrated energy accounting. A production deployment still
needs signed, independently verifiable approval/evidence provenance,
measured resource telemetry, secret rotation, centralized tamper-evident
audit storage, multi-instance persistence/locking, disaster-recovery exercises,
and an external security review. The current JSONL journal is a single-host
append-only log, not a distributed enterprise ledger.


## Production environment protection is mandatory

The cloud job targets the GitHub Actions environment named `production`.
A repository administrator must create/configure that environment before
using this workflow for any production-connected workload:

1. Open repository Settings → Environments → `production`.
2. Require at least one independent required reviewer (prefer two-person
   approval for high-impact changes) and enable prevention of self-review.
3. Restrict deployment branches to the protected release branch.
4. Keep production credentials scoped to the environment, not general
   repository secrets, wherever the integration supports it.
5. Verify the approval gate with a controlled test and preserve its audit
   evidence. A job-level environment declaration does not itself create
   reviewer rules; without configured protection rules, GitHub may allow the
   job to proceed immediately.

The workflow's `approve_execution` input is an execution-intent switch, not
a substitute for environment reviewer approval or a cryptographically signed,
task-scoped authorization artifact. Until the environment is configured and
verified, do not treat this workflow as production protected.


## Temporary production dispatch lock

The cloud runner now classifies remote inference as an external effect and
uses incomplete evidence plus pending approval until cryptographic approval
provenance and independently verifiable worker-isolation evidence are
implemented. Therefore the current cloud workflow is expected to abstain and
fail closed rather than dispatch role tasks. GitHub workflow actor/run
metadata and the PeerLink health boolean are retained only as traceability;
they are not treated as proof.

Do not remove this lock by changing evidence status to verified or setting an
environment variable. Re-enable dispatch only after the signed approval
verifier, isolation evidence verifier, security tests, and independent review
are implemented and approved.
