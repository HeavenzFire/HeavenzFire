# Always-on HeavenzFire control-plane node (v0.1)

## Scope and status

This packages the existing multi-agent Avatar Body identity/runtime service as a restartable Node.js container. It is the first always-on service slice, not the complete Agent Hive, PeerLink inference fabric, or a claim of 24/7 availability.

- Service health: `GET /health`; agent discovery: `GET /api/agents`.
- Agent identity registry persists in the named Docker volume `heavenzfire_state`.
- Per-agent simulated pose, event history, and observations remain in memory and reset on restart.
- Physical actuation remains disabled.
- The container has no model inference engine. It is a lightweight control-plane/body API component.
- No API keys or credentials are baked into the image.

## Network boundary

Compose publishes only `127.0.0.1:8799` on the host. Do not change this to `0.0.0.0:8799` and do not expose port 8799 directly to the public internet.

For remote administration, install and authenticate Tailscale on the cloud VM, then use Tailscale Serve as a tailnet-only HTTPS reverse proxy to `http://127.0.0.1:8799`. Do not enable Tailscale Funnel. Restrict tailnet ACLs to authorized devices and operators. The service itself currently has no user authentication layer; the tailnet boundary is mandatory for remote use.

The app binds to `0.0.0.0` inside the container only when both container bind variables are set. The host-published port remains loopback-only. Outside Compose, the default listener remains `127.0.0.1`.

## Provision a small Linux VM

Choose a supported Ubuntu or Debian VM with Docker Engine and the Docker Compose plugin. Start with 1 vCPU and 1 GB RAM for this lightweight service; size up only after measuring. This does not run local LLM inference or GPU rendering. Provider selection, VM creation, billing, firewall configuration, and Tailscale enrollment are operator steps and are not performed by this repository.

1. Install Docker Engine and the Compose plugin using the distribution's official instructions.
2. Install Tailscale using its official instructions and authenticate the VM to the private tailnet.
3. Clone the repository and check out the reviewed branch/commit containing this deployment.
4. From the repository root, run:

   ```sh
   docker compose -f UnifiedField/AvatarBody/compose.yaml build
   docker compose -f UnifiedField/AvatarBody/compose.yaml up -d
   docker compose -f UnifiedField/AvatarBody/compose.yaml ps
   curl --fail http://127.0.0.1:8799/health
   ```

5. Configure tailnet-only HTTPS access with Tailscale Serve, proxying to `http://127.0.0.1:8799`. Verify the hostname from an authorized second tailnet device. Confirm the VM firewall has no public inbound rule for TCP 8799.
6. Reboot the VM and verify Docker restarts the container and `/health` returns HTTP 200.

## Operations

- Status: `docker compose -f UnifiedField/AvatarBody/compose.yaml ps`
- Logs: `docker compose -f UnifiedField/AvatarBody/compose.yaml logs --tail=100 avatar-body`
- Restart: `docker compose -f UnifiedField/AvatarBody/compose.yaml restart avatar-body`
- Update: fetch the reviewed revision, rebuild, then `docker compose ... up -d`.
- Health: `curl --fail http://127.0.0.1:8799/health`.

Docker restart policy handles process/container exits, not VM loss, provider outage, or a bad release. Health checks detect a failed endpoint but do not automatically roll back an unhealthy deployment. Keep a tested rollback revision.

## Backup and recovery

The named volume contains the persistent embodiment registry. Create a backup from the repository root:

```sh
mkdir -p backups
umask 077
docker compose -f UnifiedField/AvatarBody/compose.yaml exec -T avatar-body tar -C /var/lib/heavenzfire -czf - . > "backups/heavenzfire-state-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
sha256sum backups/*.tar.gz
```

Copy backups to a second user-controlled location using an approved encrypted transfer. Do not commit backups to Git. Periodically restore into a separate, newly named Docker volume and verify the registry JSON, agent count, and application tests before considering the backup proven. Never overwrite the live volume during a drill. This v0.1 package does not yet automate off-host backup, retention, restore promotion, or disaster-recovery failover.

## Acceptance checklist

- [ ] CI builds the container and runs a health/API smoke test.
- [ ] Container reports healthy after startup.
- [ ] `/api/agents` returns all 16 canonical identities.
- [ ] Host port is bound to 127.0.0.1 only.
- [ ] Persistent registry survives container recreation.
- [ ] VM reboot restarts the container.
- [ ] Tailnet-only HTTPS works from an authorized second device.
- [ ] Public internet cannot reach the service port.
- [ ] Backup restored into an isolated volume and verified.

A deployment is not "always available" until uptime, restart, network isolation, backup restore, and failure recovery have been measured on the actual provisioned host.
