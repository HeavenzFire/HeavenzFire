# Black-swan migration checklist

This is a rehearsal and decision aid. It does not authorize a migration, wipe, credential rotation, runner installation, or service restart.

## Before an incident

- [ ] Record Windows version, architecture, disk layout, free-space reserve, and hardware inventory.
- [ ] Inventory service names and exact install paths: UnifiedField, PeerLink, poller, orchestrator, Ollama, Desktop Commander/native MCP.
- [ ] Record actual ports and health paths from local configuration; mark unknowns as unknown.
- [ ] Record Node, Git, PowerShell, Ollama versions and locally installed model identifiers.
- [ ] Identify all persistent data: databases, queues, local configs, model weights, logs, generated artifacts.
- [ ] Separate secrets from configuration; record only secret *locations/owners*, never secret values.
- [ ] Create encrypted backup snapshots and SHA-256 manifests.
- [ ] Keep one offline copy disconnected from the machine.
- [ ] Test a restore to an isolated location and record measured duration and missing dependencies.

## Trigger conditions

Treat any of these as a recovery event: storage failure, OS corruption, suspected compromise, loss of runner trust, model-store corruption, unrecoverable service drift, or inability to validate the current machine state.

## Containment

1. Stop the repository runner and remove its registration if trust is uncertain.
2. Stop local MCP listeners and disable optional peer links.
3. Preserve logs and current manifests without copying secrets.
4. Do not run unreviewed scripts or "cleanup" tools.
5. If compromise is suspected, use a known-clean recovery device for account and key operations.

## Rebuild sequence

1. Install a clean supported Windows baseline and updates.
2. Restore only verified installers and pinned dependencies.
3. Restore local model weights from a verified copy; compare hashes.
4. Restore non-secret configuration; recreate secrets locally through the owning service's documented flow.
5. Restore databases and queues from application-consistent snapshots.
6. Start services one at a time under least-privilege accounts.
7. Run loopback health probes and component tests.
8. Confirm local Ollama inference with hosted fallback disabled.
9. Verify Desktop Commander/native MCP authentication locally.
10. Re-register the repository-scoped runner only after Zach reviews the exact branch/workflow and confirms the machine is clean.

## Recovery acceptance

- [ ] Every restored file matches the expected manifest or has a documented exception.
- [ ] No secret appears in repository history, logs, reports, or test output.
- [ ] UnifiedField, PeerLink, poller, orchestrator, and Ollama have measured status results.
- [ ] Local inference succeeds without a hosted provider.
- [ ] Offline queue survives restart and replays idempotently.
- [ ] Tests pass on the restored machine.
- [ ] Zach signs off the recovery record before normal operation resumes.
