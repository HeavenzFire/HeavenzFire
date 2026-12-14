# Q16 Troubleshooting Decision Guide

## First response — all incidents
1. Stop dependent automation if state, identity, or sensor freshness is uncertain.
2. Record timestamp, affected alias, symptom, last known-good time, recent changes, and severity.
3. Preserve logs, journal, and configuration before changing anything.
4. Classify power, process, local transport, radio, authentication, configuration, resource, data quality, or physical-device fault.
5. Make one reversible change at a time. Re-run the exact failed check.
6. If evidence is incomplete, report UNKNOWN rather than guessing.

## Desktop service not reachable
- No process: verify install path, service/launcher configuration, and permissions.
- Process exists, no listener: inspect startup logs and configured port; do not launch duplicates.
- Listener on wrong interface: stop exposure safely and restore loopback/default-deny configuration.
- Connection refused: likely no listener at that address/port; confirm process and configured port.
- Timeout: check firewall, bind address, route, and service responsiveness separately.
- HTTP error: preserve status/body after redaction; distinguish liveness from readiness.
- Health succeeds but workflow fails: liveness does not prove authorization, model readiness, or end-to-end operation.

## Ollama / local model issue
- Binary missing: verify installation source and PATH.
- API unavailable: inspect process, configured host/port, and loopback listener.
- Model absent: compare expected manifest/name with local model list; do not download automatically.
- Inference fails: record model identifier, request class, timeout, and redacted error; verify memory/disk.
- Slow response: capture duration and resource use before changing quantization or worker count.
- Never open the API to the network to bypass a local connection problem.

## IoT sensor stale or implausible
1. Check device power and gateway reachability.
2. Compare sample timestamp with documented stale threshold.
3. Verify units, calibration, placement, and expected range.
4. Check radio link quality/interference and gateway queue.
5. Compare with an independent reference where safety or water quality depends on it.
6. Mark invalid/stale data explicitly; do not feed it into automation.

## BLE / LoRa / gateway disconnect
- Confirm correct radio adapter and region settings.
- Inspect pairing/bond state and gateway logs without exposing device addresses.
- Check antenna, power, interference, and physical range.
- Confirm hub capacity and queue limits.
- Do not increase radio power or relax isolation beyond legal/approved limits.
- Reconnect one device at a time and verify fresh data after pairing.

## Automation behaves unexpectedly
- Disable affected rule using documented safe procedure.
- Confirm manual override and physical safe state.
- Inspect rule version, input freshness, duplicate-event handling, schedule/clock, and conflicting rules.
- Check bounds, debounce, hysteresis, retry policy, and command idempotency.
- Verify restart does not replay a stale command.
- Re-enable only after supervised test and owner approval.

## Disk full / queue growth / resource saturation
- Pause nonessential ingestion and new work.
- Preserve journals and current logs.
- Identify large directories and owning process before cleanup.
- Apply configured retention only to eligible disposable data.
- Do not delete backups, model files, or active journals without approved recovery plan.
- Resume gradually and verify queue drain, data integrity, and resource headroom.

## Unexpected outbound connection / suspected compromise
Treat as SEV-1. Stop affected service or isolate the device using a safe, owner-authorized method. Preserve firewall/DNS/process logs and timestamps. Do not upload logs to a third party. Rotate potentially exposed credentials from a trusted device; revoke sessions/pairings. Rebuild from known-good media only after preserving necessary evidence. Keep isolated until owner/security reviewer approves reconnect.

## Recovery exit criteria
A fault is resolved only when the original failing check passes, relevant regression checks pass, data/queue integrity is reconciled, egress and permissions remain within policy, and evidence identifies residual uncertainty. Restart alone is not resolution.
