# Seraphim sensor mesh (IOT-4)

A local-only watcher core for explicitly enrolled, owner-controlled sensor devices.

## Scope and guarantees

- Supported reading types: temperature (°C), air-quality index, motion (boolean), and energy (W).
- Watcher hierarchy: device → room → site → system. Each level is an independently configured rule; aggregation/roll-up policies are intentionally left to a future adapter.
- Closed enrollment: each device has an explicit allowlist of local origins. There is no discovery, scanning, commissioning, or implicit wildcard.
- Consent is granted per device and sensor and can be revoked immediately.
- Alerts are appended to a local JSONL SHA-256 hash-chain ledger and optionally delivered to a caller-supplied in-process callback.
- No MQTT, HTTP, DNS, cloud API, telemetry exporter, background worker, or outbound socket exists in this core. A local adapter must enforce its own owner authorization before submitting readings.
- The ledger contains only alert facts needed for audit; it omits origin and unrelated sensor readings. Protect the ledger file with OS permissions and local backups.

## Quick start

```python
from datetime import datetime, timezone
from iot.seraphim.seraphim_mesh import HashChainLedger, Reading, SeraphimMesh, WatcherRule

ledger = HashChainLedger("./private-state/seraphim-alerts.jsonl")
mesh = SeraphimMesh(
    {"my-sensor": {"local://my-home/kitchen"}},
    ledger,
    [WatcherRule("kitchen-temperature", "room", {"temperature_c": ("gt", 30)})],
)
mesh.grant_consent("my-sensor", "temperature_c")
alerts = mesh.ingest(Reading(
    "my-sensor", "temperature_c", 31.2,
    datetime.now(timezone.utc), "local://my-home/kitchen",
))
```

## Tests

Run from repository root:

```sh
python -m unittest tests.test_seraphim_mesh -v
```

These tests use temporary local files and synthetic readings. They do not contact or control physical devices. Hardware adapters, cryptographic device identity, authenticated commissioning, encrypted transport, OTA, retention/rotation, and multi-node replication are separate work and are not claimed here.
