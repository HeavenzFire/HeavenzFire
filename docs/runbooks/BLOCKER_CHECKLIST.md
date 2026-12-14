# Q16 Desktop / Device Blocker Checklist

Use one copy per desktop, hub, or device onboarding. Mark PASS, FAIL, N/A, or UNKNOWN. UNKNOWN is not a pass.

## Ownership, safety, and consent
- [ ] Owner and operator authority confirmed.
- [ ] Purpose, data fields, retention, and local users identified.
- [ ] Explicit consent obtained for sensitive sensors and actuation.
- [ ] Physical hazards and device-specific safe state documented.
- [ ] Manual stop/override and recovery path identified.
- [ ] No unauthorized vehicle, lock, medical, or safety-critical control.

## Hardware and power
- [ ] Hardware model and firmware recorded.
- [ ] Power supply, battery health, thermal conditions, and installation checked.
- [ ] Required adapters/radios present and recognized.
- [ ] Storage capacity and memory headroom meet documented minimums.
- [ ] No damaged cable, enclosure, antenna, or exposed wiring.

## Desktop software
- [ ] Supported OS and architecture recorded.
- [ ] Runtime versions (Python/Node/Ollama as applicable) recorded.
- [ ] Dependencies installed from trusted sources.
- [ ] Repository path, branch, and working-tree state confirmed.
- [ ] Service configuration and log paths known.
- [ ] Listener ports mapped to expected processes.
- [ ] Local tests run; exact command and result captured.

## Network and privacy
- [ ] Loopback binding used for local-only APIs.
- [ ] Firewall default-deny policy active and reviewed.
- [ ] IoT/admin/guest segmentation reviewed.
- [ ] DNS and outbound flows understood; unexpected egress absent or blocked.
- [ ] No cloud dependency required for stated local function.
- [ ] No analytics, telemetry, or automatic log upload enabled.
- [ ] Secrets stored outside repository and evidence.

## Device / radio
- [ ] Pairing performed with owner authorization.
- [ ] Unique credentials/bonds configured where supported.
- [ ] BLE/LoRa region and legal radio settings verified.
- [ ] Sensor unit, range, calibration, sample rate, and stale threshold defined.
- [ ] Gateway offline behavior and queue limits understood.
- [ ] Actuator interlocks, bounds, and manual override tested.

## Resilience and recovery
- [ ] Backup exists and integrity/hash verified.
- [ ] Restore procedure and target are known.
- [ ] Power/network loss behavior tested safely.
- [ ] Restart/reconnect does not replay stale or duplicate actuation.
- [ ] Resource limits and disk-pressure behavior defined.
- [ ] Rollback owner and trigger conditions identified.

## Release decision
- GO: every applicable safety/security gate PASS; no UNKNOWN on critical gates.
- LIMITED GO: only noncritical items remain, scope is explicitly reduced, and owner accepts the limitation.
- NO-GO: any critical ownership, consent, physical safety, authentication, egress, integrity, or rollback gate FAIL/UNKNOWN.

Manufacturer requirements and local law take precedence. This checklist is not a substitute for electrical, radio, water-quality, medical, automotive, or other regulated professional inspection.
