# IoT Operator Runbook — Sensors, Hubs, and Actuators

Scope: owner-authorized home, agriculture, water, environmental, wearable, and other IoT endpoints. Manufacturer instructions and device-specific safety limits take precedence.

## 1. Inventory before pairing
Record a non-identifying local alias, device class, manufacturer/model, firmware version, power source, radio/transport, coarse zone, owner, intended data fields, retention, and safety impact. Do not publish serial numbers, MAC addresses, precise coordinates, health readings, or pairing secrets.

Classify the device:
- Read-only sensor: temperature, humidity, soil moisture, water level/quality, energy meter.
- Sensitive sensor: wearable/health, camera, microphone, occupancy, location.
- Actuator: irrigation valve, relay, lock, heater, pump, motor, vehicle interface.
- Gateway: local hub, BLE coordinator, LoRa gateway, protocol bridge.

Actuators require a documented safe state, physical override, bounds, and manual recovery path before automation is enabled.

## 2. Pairing and onboarding
1. Confirm owner authority and explicit consent for relevant data/actions.
2. Use manufacturer-documented local pairing. Keep pairing mode physically/time limited.
3. Change default credentials where supported; use unique local credentials in an owner-controlled secret store, never Git or evidence.
4. Prefer local protocols and hub control. Do not enable vendor cloud or remote access as a prerequisite for local operation.
5. Segment IoT devices from desktop/admin networks. Permit only required hub-to-device flows.
6. Record firmware/config version and a redacted configuration fingerprint.
7. Verify a harmless read-only sample, timestamp freshness, units, and plausible range.
8. For actuators, test manual stop/override and fail-safe behavior before enabling schedules or rules.

## 3. Sensor data quality
For every metric, document unit, valid range, sample interval, calibration date/source, stale threshold, and missing-data behavior. Never silently substitute zero for missing, stale, or invalid readings. Use UNKNOWN, STALE, or OUT_OF_RANGE states.

For water/irrigation, validate placement and calibration against an independent reference before relying on automated watering. For LoRa, record region-compliant radio settings and link quality; do not exceed legal power, duty-cycle, or frequency constraints. For BLE, use authenticated/bonded pairing where supported and minimize scan duration and collected identifiers.

## 4. Local alerting
- Evaluate rules on the local hub where feasible.
- Use hysteresis, debounce, rate limits, and stale-data checks to prevent alert storms.
- Alerts identify device alias, metric, observed value/unit, threshold, timestamp, and safe operator action.
- Do not include personal identifiers or raw sensitive streams in notifications.
- A disconnected gateway must not report a stale last-known value as current.
- Local alarms and physical safety controls remain independent of internet availability.

## 5. Automation and actuation
Before enabling a rule, verify allowed target/operation, fresh valid input, rate/duration/cumulative limits, fail-closed conflict handling, manual override priority, device-specific safe state on loss of hub/clock/sensor/network, restart behavior, and local auditability.
Start in observe-only mode. Test dry-run output where available. Physical actuation requires supervised low-risk testing and explicit owner approval. Do not run unattended tests on locks, heaters, pumps, vehicles, or hazardous systems.

## 6. Disconnect / replace / retire
1. Disable automation and confirm physical safe state.
2. Revoke local credentials/bonds and remove routing/firewall allowances.
3. Export only necessary owner-approved configuration; do not export raw personal data by default.
4. Remove stale registry entries and alert routes.
5. Verify the hub no longer accepts commands from the retired identity.
6. Reset/recycle hardware using manufacturer guidance.

## IoT acceptance
- [ ] Owner authority, purpose, and consent documented.
- [ ] Device alias and firmware recorded without exposing identifiers.
- [ ] Local pairing and credential rotation completed where supported.
- [ ] Network segmentation and egress policy reviewed.
- [ ] Sensor units, calibration, range, and stale behavior verified.
- [ ] Actuator safe state, physical override, and rate limits verified where applicable.
- [ ] Offline behavior and restart/replay behavior tested.
- [ ] Local alert tested without external telemetry.
- [ ] Retirement/revocation procedure available.
