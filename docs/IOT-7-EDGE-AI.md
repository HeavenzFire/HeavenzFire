# IOT-7 — Edge AI inference nodes

## Scope and trust boundary

This worker adds offline-capable primitives for Zach-owned devices only. The
library performs no network access, telemetry, device discovery, remote
collection, shell execution, or automatic deployment. Integrators must enforce
device ownership and local consent before invoking it.

## Tiny-model format

```json
{
  "weights": [[1, -2], [3, 4]],
  "scales": [0.5, 0.25],
  "bias": [0.0, 1.0]
}
```

The bounded int8 linear runner is a reference CPU implementation, not a claim
of hardware acceleration or a general-purpose neural-network framework. Input
dimensions and finite numeric values are validated.

## Federated learning boundary

`aggregate_updates` accepts client-side model deltas only, clips each
delta by L2 norm, and computes an equal-weight mean. Raw examples remain local
by design. The helper is not secure aggregation, does not defend against
colluding participants, and does not provide a formal differential-privacy
guarantee. Optional Gaussian noise is experimental and must not be described
as DP without a threat model, calibrated parameters, and a privacy accountant.

## Signed model OTA

The OTA helper verifies a locally provisioned Ed25519 public key, canonical
manifest signature, SHA-256 digest, supported format, and strictly increasing
version before atomically replacing the model file. No key retrieval or OTA
network transport is implemented. The caller owns key provisioning, durable
anti-rollback state, update authorization, and recovery policy.

Manifest signed fields are exactly `version`, `sha256`, `format`.
The model format identifier is `hf-int8-linear-json-v1`.

Install the optional verification dependency and run tests:

```bash
python -m pip install cryptography
python -m unittest discover -s tests -p 'test_*.py' -v
```

## Energy accounting

`EnergyBudget` enforces a caller-supplied millijoule estimate. It is a
policy budget, not a physical measurement. A platform-specific meter must
calibrate estimates and feed them into this interface. A rejected inference
must not be run by the calling scheduler.

## Evidence packet

Expected evidence name: `evidence/IOT-7-edge-ai-inference-v1/`

Capture test output, Python version, dependency versions, commit SHA, model
fixture digest, signature-verification result, tamper rejection, downgrade
rejection, offline test result, and energy-budget boundary results. Do not
include sensor records, private model data, private keys, or personal data.
