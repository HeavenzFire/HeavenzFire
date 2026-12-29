# Private runner-control repository template

Instantiate this directory's design in a separate private repository named
HeavenzFire/runner-control. Do not mirror it into the public repository after
instantiation if it contains host-specific identifiers or operational settings.

## Ownership and revocation
- Repository owner retains administration and branch protection authority.
- One named ZDH runner only; GitHub runner labels: self-hosted, zdh, windows.
- Runner service account is least-privilege and scoped to a dedicated workspace.
- No arbitrary shell dispatch endpoint; workflows execute checked-in scripts only.
- Disable runner registration / revoke its token to revoke GitHub execution.
- Revoke Cloudflare dispatch secret, ZDH tunnel token, and Supabase service-role
  key independently. Never print or commit their values.
- Every workflow is manually dispatched or explicitly allowlisted; no hidden
  background agent or remote desktop access.

## Runner policy
- Max concurrent inference: 1; queue: disabled; busy response: HOLD.
- Minimum free memory: 2048 MiB on the 8 GiB host.
- One model loaded at a time. Switch only after completion and unload.
- Receipt write and independent readback must finish before the next model starts.
- Synchronize evidence to GitHub artifacts after each verified receipt.
- No spend, external contact, public posting, deletion, force-push, or main merge.

## Repository setup
1. Create this repository as private under the owner's account.
2. Copy the private templates into it; add no secret values to source.
3. Add a protected environment requiring owner approval for deployment workflows.
4. Add only the ZDH runner labels and restrict it to this repository.
5. Configure secret names out of band; do not print them in logs.
6. Enable one workflow at a time after the local admission check passes.
