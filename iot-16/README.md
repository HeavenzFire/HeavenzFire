# IOT-16 Drone Telemetry & Mission Safety (simulation-first)

Offline-capable Python reference package for validating synthetic telemetry and benign mission proposals. It does **not** connect to a flight controller, arm a vehicle, issue navigation commands, or authorize flight.

- Validate WGS84 telemetry, monotonic timestamps, finite values, altitude/speed limits, stale samples, and low-battery states.
- Validate waypoints against circular or polygon geofences and configured AGL/speed/battery limits.
- Redact precise coordinates from operational privacy records.
- Restrict mission labels to survey, inspection, agriculture, search-and-rescue, and training.
- Fail closed on malformed inputs or violated constraints.

## Tests
```sh
python -m unittest discover -s tests -v
```
No third-party dependencies or network access are required. Tests use synthetic coordinates only.

## Safety boundary
A successful validator result means only that a synthetic route passed these software checks. It is not proof of airworthiness, legal compliance, RF link quality, obstacle clearance, safe return capability, or permission to fly. Physical integration requires separate Zach authorization, independent safety review, and site-specific procedures.
