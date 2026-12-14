# Control-plane deployment and rollback runbook

**Target:** Windows 11 / Node.js; loopback only; default port 8765.  
**Status:** Runbook only. No host deployment has been performed by this branch.

## Preflight

1. Confirm the source commit and working tree are clean.
2. Use a supported Node.js LTS runtime; record `node --version`.
3. Run tests:

   ```powershell
   node --test .\infrastructure\control-plane\control-plane.test.cjs
   ```

4. Check port ownership without terminating anything:

   ```powershell
   Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue |
     Select-Object LocalAddress, LocalPort, State, OwningProcess
   ```

5. If any listener exists—including PID 4 / HTTP.sys—STOP. Identify its owner and obtain explicit human authorization before any host-level change. This release does not take over an occupied port.
6. Generate a unique control token using an approved local secret manager. Do not put it in the repository, terminal history, issue, or log.

## Start (manual, foreground)

From repository root:

```powershell
$env:HEAVENZFIRE_CONTROL_TOKEN = '<retrieve from local secret manager>'
node .\infrastructure\control-plane\control-plane.cjs
```

Expected bind: `127.0.0.1:8765`. The process exits if the port is occupied. Keep it in the foreground for initial testing; do not install an auto-start service until ownership, recovery, and stop procedures are approved.

Health check (no token required, loopback only):

```powershell
Invoke-RestMethod http://127.0.0.1:8765/health
```

Authenticated state check:

```powershell
$headers = @{ Authorization = "Bearer $env:HEAVENZFIRE_CONTROL_TOKEN" }
Invoke-RestMethod http://127.0.0.1:8765/v1/state -Headers $headers
```

## Offline-first behavior

The service starts OFFLINE. Local operations remain separate from network availability. Online mode is unavailable until a trusted verifier is implemented and independently reviewed. Do not fake online readiness by setting a boolean or bypassing the verifier.

## Rollback

1. Stop the foreground process with Ctrl+C. If later supervised, stop it through that supervisor's documented service name; do not kill an unknown PID.
2. Verify the listener is gone and the previous owner of port 8765, if any, remains untouched.
3. Restore the prior immutable release directory or prior Git commit. Do not overwrite user state or the append-only journal.
4. Restart the previous release in OFFLINE mode and verify its health/version.
5. If the prior release cannot be verified, leave the service stopped and escalate to the named human owner.
6. Record source/target commit, artifact hashes, operator, timestamps, reason, and verification output.

## Deployment prohibition

No named infrastructure owner is assigned in this increment. The port-8765 conflict is documented but unresolved. Therefore this branch authorizes no installation, service registration, port takeover, online activation, or production deployment.
