# Ed25519 human approval broker

This module supplies a cryptographic approval primitive for Unified Field. It is intentionally opt-in: adding this module does **not** enable bridge writes or orchestrator execution. The existing production entrypoints remain fail-closed until an operator configures the verifier and private-key custody workflow.

## Contract

An approval envelope is `{ payload, signature }`. The Ed25519 signature covers a canonical, key-sorted JSON representation of the payload. The payload binds:

- exact action name;
- SHA-256 digest of the exact action + subject object;
- canonical approver identity and rationale;
- issue time, expiry (maximum ten minutes), unique approval ID and nonce;
- protocol version and signature method.

Verification rejects a wrong action, changed subject, invalid signature, expired/future-dated envelope, excessive lifetime, malformed nonce, or replay. A successfully verified nonce is claimed with an exclusive file create and fsync; the marker survives process restarts. Use a separate state directory for each independently verifying service when the same signed envelope must be checked by both bridge and orchestrator. Never share private keys with agents or model processes.

## API

```js
const {
  generateEd25519KeyPair,
  signApproval,
  createEd25519ApprovalVerifier
} = require('./ed25519-approval-broker.cjs');

const keys = generateEd25519KeyPair(); // provision once; keep privateKey offline/protected
const subject = { taskId: '...', goalHash: '...' };
const evidence = signApproval({
  privateKey: keys.privateKey,
  action: 'execute_task',
  subject,
  approvedBy: 'operator identity',
  reason: 'Reviewed this exact task'
});
const verifier = createEd25519ApprovalVerifier({
  publicKey: keys.publicKey,
  stateDir: '/protected/path/approval-replay'
});
const verified = await verifier({ action: 'execute_task', subject, evidence });
```

Persist the private key outside the repository with restrictive OS permissions. Distribute only the public key to the service. Do not place either key in GitHub Actions secrets for ordinary CI tests; the tests generate ephemeral keys.

## Release gates not satisfied by this library alone

- No Windows OS-authenticated approval UI or operator identity enrollment is provided.
- The LocalOrchestrator entrypoint supports opt-in verifier wiring through the public-key and replay-state environment variables; this path has not yet been validated on the actual Windows host.
- Replay state directory permissions, backup/restore, multi-process locking and filesystem semantics must be validated on the actual Windows host.
- The signer must run in an operator-controlled process, not an agent or model.
- CI unit tests are not evidence of a real human approval ceremony or host deployment.

Keep `HF_APPROVAL_PUBLIC_KEY_FILE` unset in production until those gates are addressed. That preserves the current fail-closed/no-task-execution default. Configuring it opts the LocalOrchestrator into signature verification and should only happen after key custody and state-directory permissions have been reviewed. The credential-bearing GitHub bridge is not part of this integration.

## Operator key and signing CLI

Provision a keypair on the operator-controlled host:

```sh
node UnifiedField/FieldCore/approval-cli.cjs keygen /protected/heavenzfire-approval
```

Move only `approval-public.pem` to the service host. Keep `approval-private.pem` under the operator's control; apply a Windows ACL that grants read access only to the approving operator. The CLI creates restrictive POSIX modes where supported, but does not configure Windows ACLs.

Create a request JSON containing the exact action and subject expected by the protected endpoint, plus the operator identity and rationale. Sign it locally:

```sh
node UnifiedField/FieldCore/approval-cli.cjs sign /protected/heavenzfire-approval/approval-private.pem request.json approval-evidence.json
```

Configure both service processes with:

- `HF_APPROVAL_PUBLIC_KEY_FILE`: path to the public PEM.
- `HF_APPROVAL_STATE_DIR`: writable protected root for replay markers.

The bridge uses `<state-root>/github-bridge`; the orchestrator uses `<state-root>/local-orchestrator`. Both verify the same signed task approval independently, each with its own replay ledger. With no public-key path configured, both retain the existing fail-closed behavior. If a key path is configured but the state root is missing or unreadable, startup fails rather than silently disabling verification.

For task execution, the signed subject is `{ "taskId": "<bridge-task-id>", "goalHash": "<sha256-of-exact-task-goal>" }` and action is `execute_task`. The bridge passes that same UUID as the LocalOrchestrator task ID, and the orchestrator requires the signed `taskId` to equal its own task ID. This prevents transferring a valid approval to a different task that happens to have identical goal text. Duplicate externally bound task IDs are rejected. Do not sign a generic or approximate subject. For GitHub writes, sign the exact action and fingerprint subject generated by the bridge's write request; an approval for one payload must never be reused for another.
