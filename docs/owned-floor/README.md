# HeavenzFire owned floor — contract scaffold

This is the public, non-secret interface contract. Private runner credentials, host identifiers,
deployment values, and operational configuration belong only in a separately instantiated
private runner-control repository.

## Control plane
- ZDH is a single-worker execution target. Admission is fail-fast: concurrency is one,
  no work queue is created, and a busy or memory-constrained host returns HOLD.
- Model switching is sequential: finish one inference, unload/evict it, admit the next
  model, run it, then synchronously persist and read back its receipt before advancing.
- Cloudflare authenticates dispatch requests and claims a unique request ID in Supabase
  before forwarding to the explicitly configured ZDH tunnel endpoint.
- Supabase is the append-only ledger for dispatch claims and inference receipts.
- GitHub is the source/evidence system of record. CI validates contracts; it does not
  claim that a local inference occurred.
- Dots roles have explicit model/provider identities. A role invocation counts only
  when a completed receipt is persisted and read back.

## Trust boundaries
1. No secret values are committed. Configure Worker secrets and private repository
   variables/secrets out of band after the private repository exists.
2. The edge has no arbitrary URL input. Its ZDH target is a fixed deployment binding.
3. No local shell endpoint is exposed by this contract.
4. No model request is queued. Busy, low-memory, or disconnected states fail closed.
5. No raw prompt or model output is stored in the ledger. Store hashes and measured metadata only.
6. Revocation is explicit: disable the Worker route/secret, revoke the ZDH tunnel credential,
   and revoke the Supabase service-role credential. Record revocation in the private control repo.
7. GitHub changes remain branch-only. No merge is authorized by this scaffold.

## Activation sequence
1. Instantiate a private HeavenzFire/runner-control repository with restricted access.
2. Copy private templates/configuration there; never put secret values in this repository.
3. Configure Cloudflare Worker secrets and fixed ZDH dispatch binding.
4. Apply the Supabase migration in a controlled project.
5. Install the ZDH admission script and one-worker runner service.
6. Run contract CI, then a real one-model inference and verify its ledger receipt.
7. Only after evidence exists, enable scheduled GitHub sync.

## Evidence states
planned and contract-tested are not execution. An inference count is zero until a real local
model call completes and its unique receipt is written and read back from Supabase.
