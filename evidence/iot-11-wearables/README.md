# IOT-11 Evidence Record

Evidence root: evidence/iot-11-wearables/<UTC timestamp>/

Required artifacts:
- run.json: repository, branch, commit SHA, UTC timestamp, platform/runtime, command, exit code, test count, and synthetic/device data classification.
- test-output.txt: unedited test output.
- sha256.txt: SHA-256 digests for every evidence artifact.
- consent-proof.json: opaque grant ID, exact metric/purpose scope, owner-attestation reference, grant/revocation timestamps. Never include personal identifiers or BLE addresses.
- hardware-report.json: only when a Zach-owned wearable is explicitly authorized and actually tested; record make/model/firmware and test method, but redact serials and radio addresses.

Template run.json:
{
  "work_item": "IOT-11",
  "repository": "HeavenzFire/HeavenzFire",
  "branch": "worker/iot-11-wearable-health-sensors-20261214",
  "commit": "<actual commit SHA>",
  "timestamp_utc": "<RFC3339 UTC>",
  "runtime": "Python <version>",
  "command": "python -m unittest discover -s iot/wearables/tests -v",
  "exit_code": null,
  "tests_passed": null,
  "tests_failed": null,
  "data_classification": "synthetic",
  "hardware_accessed": false,
  "network_accessed_by_package": false
}

Do not fill in unmeasured results. At branch creation time, tests are authored but not executed; no wearable hardware was accessed. This record is a schema/template, not a claim of test success.
