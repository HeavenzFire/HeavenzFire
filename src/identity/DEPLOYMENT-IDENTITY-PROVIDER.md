# Deployment identity provider contract

The cloud runner requires an independently pinned provider before it contacts PeerLink. Configure non-secret Actions variables `HF_IDENTITY_PROVIDER_MODULE` (absolute module path inside `GITHUB_WORKSPACE`) and `HF_IDENTITY_PROVIDER_SHA256` (lowercase SHA-256 provisioned independently of the checked-out module).

The module exports `createIdentityAuthorizationProvider()`, returning `authorizeDispatch(request)`, positive `trustGeneration`, non-empty `checkpointRevision`, and `close()`. The authorizer must verify an Ed25519 `agent-hive-dispatch.v1` statement bound to exact run/task/role/backend/model/approval/goal digest, verify current root-signed trust material through `verifyAndAdvanceTrustCheckpoint` and an independently protected linearizable CAS store, and consume a nonce in a transactional shared replay store.

The runner verifies the module digest before loading it, rejects symlinked files and paths outside the workspace, requires identity and autonomy gates to ALLOW the same task/approval, and closes the provider in `finally`. Missing configuration, invalid pins, contract errors, or abstentions block dispatch.

No production provider, root-key custody, protected checkpoint backend, or shared replay database is included. Until those independently operated components are supplied and reviewed, cloud execution stops before contacting PeerLink. Unit tests of this interface do not certify a live deployment.
