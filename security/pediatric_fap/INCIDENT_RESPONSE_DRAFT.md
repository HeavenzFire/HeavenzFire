# Incident response — draft runbook

**Scope:** synthetic/reference system only. No external contact, notification, deployment, or production incident handling is authorized by this document.

## Severity model
- SEV-0: suspected immediate risk to a child or active safety-critical decision.
- SEV-1: authorization, identity, ledger, key, or asset-integrity failure with potential material impact.
- SEV-2: privacy exposure, service outage, backup failure, or repeated policy abstention.
- SEV-3: documentation, usability, or non-critical reliability defect.

Severity labels guide internal triage; they do not establish that an incident occurred.

## Safe response sequence
1. **Stop the affected action.** Default to ABSTAIN; preserve DENY for verified prohibited actions.
2. **Isolate the affected capability** using an already-authorized, reversible control. Do not improvise disk or infrastructure changes.
3. **Preserve evidence**: exact branch/HEAD, workflow run, timestamps, relevant hashes, minimal logs, and a clear chain of custody. Do not copy secrets or real personal data into tickets.
4. **Check integrity independently**: verify key status, signature scope, nonce/replay state, ledger chain, Rootkeeper manifest and object hashes.
5. **Assess exposure and impact** with designated privacy, clinical, security, and legal reviewers. Do not speculate about causes or affected people.
6. **Recover only from verified backups** after backup and rollback evidence pass. The current Rootkeeper disk lane remains read-only and has no repair executor.
7. **Re-test** the affected safety invariants on synthetic fixtures and exact commit SHA.
8. **Document closure** with findings, residual risks, evidence references, reviewer identities, and a follow-up owner.

## Prohibited shortcuts
No silent key replacement, trust-on-first-use, deletion of evidence, destructive disk repair, bypass of dual authorization, self-approval, public statements, sponsor outreach, or payment execution.

## Acceptance evidence
Synthetic tabletop scenarios for key compromise, revocation, ledger tampering, backup corruption, consent uncertainty, and coordinator race conditions; independent reviewer sign-off remains required.