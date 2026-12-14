# IOT-4 — Seraphim sensor mesh evidence packet

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/iot-4-seraphim-sensor-mesh`
- Base: `main`
- Scope: local ingestion core for owner-enrolled devices/origins only.
- Sensors: temperature °C, air-quality index, motion boolean, energy W.
- Watcher levels: device, room, site, system.
- Consent: per-device/per-sensor grant and revocation.
- Alert record: minimal threshold event with UTC timestamp and hash-chain digest.
- Outbound network: none implemented; no transport or exporter is present.
- Tests: `python -m unittest tests.test_seraphim_mesh -v` (must be run in a Python checkout; connector-only commits do not execute tests).
- Physical-device validation: NOT RUN. No devices were contacted.
- CI status: NOT VERIFIED at commit creation.
- Limitations: no hardware drivers, authenticated device identity, encryption, secure commissioning, aggregation, OTA, ledger rotation, or distributed consensus. SHA-256 chaining detects accidental/tamper edits but is not a keyed signature and does not prevent an attacker with write access from rewriting the whole file.
- Approval: pending Muse verification and Zach review; do not merge to main without explicit approval.
