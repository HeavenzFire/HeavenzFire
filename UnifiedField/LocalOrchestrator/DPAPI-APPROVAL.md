# HeavenzFire Local Approval Boundary

## Purpose

This flow separates task proposal, interactive approval, and execution. Model output is never authorization. The production launcher configures a loopback-only coordinator with bearer authentication and a DPAPI-protected HMAC approval verifier.

## Operator workflow

Run these commands from Windows PowerShell 5.1 in this directory:

1. Start the local coordinator:

   `./Start-HeavenzFireLocalOrchestrator.ps1`

2. Create a proposal. This does not execute it:

   `./New-HeavenzFireTask.ps1 -Goal "Describe the bounded engineering task."`

   For a source-bound task, also provide the exact 40-character candidate commit:

   `./New-HeavenzFireTask.ps1 -Goal "Review this candidate revision." -CandidateCommit "<40-character-commit-sha>"`

3. Review and approve the exact proposal:

   `./Approve-HeavenzFireTask.ps1 -TaskId "<task-guid>"`

   The script displays the exact task goal and SHA-256 digest, asks for a one-line reason, and requires the exact phrase `APPROVE <task-guid>`. It then submits signed evidence to the coordinator.

4. Execution requires a second explicit confirmation:

   `RUN <task-guid>`

   If this second confirmation is not supplied, the task remains approved but is not run.

## Cryptographic and state binding

- The 32-byte HMAC key is generated with a cryptographic random-number generator and protected with Windows DPAPI `CurrentUser`.
- The API bearer token is also stored with DPAPI `CurrentUser`.
- The approval signature binds the action, exact task GUID, exact goal SHA-256, approval GUID, Windows account name, reason, and issuance timestamp.
- The verifier rejects altered context, invalid signatures, signatures older than five minutes, and signatures dated more than one minute in the future.
- The task must still be in `proposed` state. Successful approval is persisted before execution can be requested.
- The coordinator's task API requires the bearer token whenever configured. The production launcher requires both protected credentials before starting the service.
- The health endpoint remains readable without the API token and reports only configuration booleans, not secret material.

## Security limits

This is a local interactive approval control, not hardware-backed identity or non-repudiation. DPAPI `CurrentUser` protects secrets at rest from other Windows accounts, but malware or a process already executing as the same Windows user may be able to use that user's DPAPI context or inspect the coordinator process environment. Keep the Windows account secured and do not expose the coordinator beyond loopback.

The HMAC key is symmetric: a process that obtains it can forge signatures. The Windows account name in the signed evidence is an attribution label supplied by the local signer, not an independently attested identity claim.

The mesh bridge receipt is a separate mechanism. This change does not treat a mesh receipt as approval and does not claim that mesh dispatch is integrated into this coordinator. Mesh execution needs its own separately verified adapter and receipt contract.

## Rollback

Timestamped backups are created before modifying the orchestrator and launcher. To roll back, restore the corresponding `.pre-dpapi-approval-*.bak` orchestrator and the prior launcher backup. Do not delete the DPAPI credential files as part of rollback; doing so would invalidate the local credentials and require deliberate reinitialization.
