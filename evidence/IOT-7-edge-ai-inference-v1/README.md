# IOT-7 evidence packet

This directory is reserved for reproducible execution evidence. Do not claim
tests passed until they have been run in the target environment.

Required artifacts:
- `test-output.txt` — complete unittest output and exit status.
- `environment.txt` — Python and dependency versions.
- `manifest-fixture.json` — non-sensitive signed test manifest.
- `SHA256SUMS` — hashes of evidence artifacts.
- `limitations.md` — hardware, energy-meter, privacy, and OTA limits.

Never store private signing keys, raw training examples, sensor records, or
device identifiers in this evidence packet.
