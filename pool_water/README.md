# IOT-23 — Pool and Water Systems

## Scope
Local-only, Zach-owned pool/water assets. This package is a fail-closed monitoring,
decision, and protocol-ingress reference. It is not a certified pool controller
and is not a substitute for manufacturer controls, electrical code, plumbing
requirements, listed safety devices, or a qualified pool professional.

## Subsystems
- Pump running and flow-proven inputs; circulation recommendations.
- Heater logical enable gate requiring fresh sensors, adequate level, no leak,
  no heater fault, confirmed pump operation, and proven flow.
- pH and free-chlorine monitoring with configurable advisory ranges.
- Water-level, leak, sensor-freshness, and freeze-risk watchers.
- MQTT/CoAP-shaped inbound sensor-resource validation only.
- SeraphimWatcher deterministic local evaluation.

## Safety invariants
1. Missing, stale, future-dated, or invalid critical sensor data fails closed.
2. Heater permission is a logical gate only; physical independent interlocks
   must be wired and tested outside this software.
3. Chemical dosing is always disabled. No automatic chlorine or acid/base dosing.
4. Remote actuation is always disabled.
5. Freeze handling is a local operator recommendation, never an unattended
   command to run equipment. Leak/low-level conditions suppress circulation advice.
6. Network egress is default-deny. This module has no network client, broker
   publisher, DNS resolver, or socket usage.
7. Only allowlisted `pool/telemetry/<field>` scalar sensor resources are parsed.
   Command topics/resources and unknown fields are rejected.

## Protocol boundary
`parse_inbound(Transport.MQTT | Transport.COAP, resource, payload)` validates
an already-delivered payload. It does not implement a broker, CoAP server/client,
discovery, credentials, transport encryption, or network connection. Deployment
must bind only to an isolated local interface with authenticated device identity,
and must enforce firewall egress deny independently.

## Run tests
From this directory:
```sh
python -m unittest discover -s tests -v
```

## Hardware commissioning — NOT PERFORMED
Before any device integration, Zach must inventory and authorize each owned
device, review manufacturer wiring diagrams, verify independent flow/pressure/
over-temperature/low-water protections, test emergency shutdown, and validate
sensor calibration. No production control is authorized by this repository
change. Never bypass a manufacturer interlock or use this package as the sole
heater or chemical safety mechanism.
