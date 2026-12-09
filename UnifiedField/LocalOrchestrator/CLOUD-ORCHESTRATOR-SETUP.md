# HeavenzFire Cloud Agent Orchestrator

This is an on-demand GitHub-hosted coordinator, not a permanently running cloud server. GitHub Actions supplies the ephemeral Ubuntu runner. The runner reaches the PeerLink hub over Tailscale HTTPS; the hub dispatches inference to the local worker and the unified inference fabric on ZDH. Local model ports are never exposed to the public internet.

## GitHub configuration

In repository Settings → Environments, create an environment named `heavenzfire-cloud-orchestrator` and configure **required reviewers** (at least one trusted maintainer). Store the four credentials below as **environment secrets**, not repository secrets. Do not allow untrusted contributors to approve this environment.

- `HF_PEERLINK_URL`: HTTPS Tailscale Serve URL for the PeerLink hub, including trailing slash, for example `https://zdh.<your-tailnet>.ts.net/`. Use your actual MagicDNS hostname.
- `HF_PEERLINK_TOKEN`: the existing PeerLink hub bearer token (at least 32 characters).
- `TS_OAUTH_CLIENT_ID`: Tailscale OAuth client ID.
- `TS_OAUTH_SECRET`: Tailscale OAuth client secret.

Optional repository variable:

- `HF_PEERLINK_MODEL`: model alias registered in the local inference fabric; default is `heavenzfire-fast`.

The workflow is restricted to dispatches against the protected `main` ref and checks out `main` explicitly. A run selected against any other ref will not dispatch. The protected GitHub environment approval is an additional human gate before any environment secret is made available. Configure the required reviewers before enabling these credentials.

Create a Tailscale OAuth client that can tag the GitHub runner as `tag:github-actions`. In the tailnet ACL/grants, permit `tag:github-actions` to reach only the PeerLink hub's Tailscale Serve HTTPS endpoint (TCP 443) on the tagged ZDH device. Do not grant broad tailnet access.

## ZDH prerequisites

- PeerLink hub is running on loopback port 18990.
- PeerLink agent is online and registered with the hub.
- The PeerLink agent's inference URL is `http://127.0.0.1:11820`.
- The unified inference fabric is healthy and its selected model route completes inference.
- Tailscale Serve exposes only the loopback PeerLink hub over HTTPS. If Serve is not already configured, run this locally on ZDH after confirming the intended tailnet device and ACL:
  
  ```powershell
  tailscale serve --bg http://127.0.0.1:18990
  tailscale serve status
  ```

  Store the exact HTTPS Serve URL shown by your tailnet as `HF_PEERLINK_URL`. Do not use a public reverse proxy or expose ports 11820, 11814, 11815, 11816, or 11434.

## Launch

1. Ensure the `heavenzfire-cloud-orchestrator` environment has required reviewers and all four environment secrets.
2. Select **Run workflow**.
3. Enter a bounded goal (maximum 4000 characters).
4. Select the `main` ref. Review the goal and set `approve_execution=true` only when you explicitly authorize dispatch. The protected environment reviewer must also approve the run.
5. The cloud runner joins the tailnet, creates a task proposal, records explicit approval, and dispatches the 16 role prompts sequentially through PeerLink.
6. The run fails unless all 16 role results complete successfully.

The workflow does not run on every push. It is manually dispatched and requires an explicit boolean approval. It uses a GitHub-hosted ephemeral runner, so it is cloud-based orchestration but not a persistent always-on service.

## Verification boundary

A completed role run is analysis, not proof that its conclusions are correct. The task remains UF-TCP **ABSTAIN** until a separate evidence-bound verification process accepts the exact candidate revision. The workflow cannot merge pull requests, deploy code, run shell commands on ZDH, or execute model-generated code.

## Troubleshooting

- Missing secrets: configure all four required secrets in repository Actions settings.
- Tailscale authentication failure: confirm the OAuth client can tag runners as `tag:github-actions`.
- Connection timeout: check Tailscale Serve status, the hub health endpoint on ZDH, tailnet ACL grants, and that the PeerLink agent is connected.
- Inference failures: check the fabric's `/health` and `/v1/models` endpoints on ZDH, then check the selected model route locally.
- A 16-role run can take a while because one inference worker processes roles sequentially; the job timeout is 90 minutes.