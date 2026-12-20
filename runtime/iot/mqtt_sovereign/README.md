# HeavenzFire Sovereign MQTT Edge Runtime

Repository: `HeavenzFire/HeavenzFire`  
Worker branch: `worker/iot-mqtt-sovereign-runtime-20261214`

## Scope

A self-hosted, offline-capable MQTT 3.1.1 QoS-0 broker core for **explicitly enrolled, Zach-owned devices and origins only**. It has no upstream broker, cloud dependency, telemetry exporter, discovery scan, or outbound socket path. The default listener is loopback; LAN binding requires an explicit operator choice and host firewall policy.

The runtime enforces:
- Device identity by provisioned HMAC-SHA256 token (stored as a secret outside the repository).
- Per-device topic namespace: `hf/<device-id>/...`; publish/subscribe are restricted to that device's namespace and explicitly granted shared read topics.
- Egress default-deny: this broker never initiates outbound connections.
- Fractal topic hierarchy and bounded retained-free in-memory fan-out.
- Seraphim watcher: hash-chained, metadata-only security events; payloads and credentials are never written to the audit ledger.
- Offline operation; restart clears volatile sessions and subscriptions. Persistence is deliberately not enabled by default.
- Explicit revoke by removing a device from the enrollment registry and restarting the service.

## Run

Python 3.11+, standard library only:

```sh
python -m unittest discover -s runtime/iot/mqtt_sovereign/tests -v
HF_MQTT_BIND=127.0.0.1 HF_MQTT_PORT=18883 \
HF_MQTT_DEVICES=/etc/heavenzfire/iot-devices.json \
HF_MQTT_AUDIT=/var/lib/heavenzfire/mqtt-events.jsonl \
python runtime/iot/mqtt_sovereign/mqtt_runtime.py
```

Enrollment file format (permissions 0600; tokens generated out-of-band and never committed):

```json
{"devices":{"sensor-01":{"token":"REPLACE_WITH_RANDOM_SECRET","publish":["hf/sensor-01/telemetry/#"],"subscribe":["hf/sensor-01/commands/#","hf/shared/status/#"]}}}
```

The example grants are illustrative; create one record per owned device. Do not reuse tokens.

## Protocol and limitations

Supports MQTT 3.1.1 CONNECT with username/password token, PUBLISH QoS 0, SUBSCRIBE QoS 0, PINGREQ, and DISCONNECT. QoS 1/2, retained messages, persistent sessions, will messages, wildcard subscription matching beyond terminal `/#`, TLS termination, and MQTT 5 are intentionally unsupported in this first worker slice. Place a locally managed TLS proxy in front before exposing beyond loopback; never expose plaintext MQTT to an untrusted network.

This is a broker core, not a completed production deployment. No physical device was contacted and no device has been enrolled by this commit. Bind/firewall/TLS hardening and hardware-in-loop tests remain deployment gates.
