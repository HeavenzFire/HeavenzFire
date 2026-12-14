# IOT-2 acceptance and evidence

| Check | Expected result | Status in this change |
|---|---|---|
| Five protocol adapters | Common normalized event contract | Unit-tested |
| Device authorization | Reject IDs outside explicit allowlist | Unit-tested |
| Commissioning | Owner + physical presence + expiry + proof | Unit-tested |
| Remote commissioning | Reject | Unit-tested |
| MQTT/CoAP | Explicit client and endpoint injection only | Fake-client unit-tested |
| Offline queue | Bounded FIFO, TTL, retry after reconnect | Unit-tested |
| Duplicate suppression | Stable event digest and bounded recent cache | Implemented; identical event/time replay test recommended |
| Default network egress | No clients/endpoints auto-created | Constructor behavior tested |
| Real radio integration | Per-vendor SDK callback mapping | Not implemented |
| Durable offline journal | Encrypted crash-safe persistence | Not implemented |
| Hardware-in-loop | Device pairing, RF, interoperability, regional compliance | Not run |

## Evidence record

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/iot-2-protocol-bridges`
- Commit: populated after branch commit
- Unit test command: `python -m unittest discover -s tests -p 'test_iot_bridges.py' -v`
- Hardware tests: NOT RUN
- Production validation: NOT CLAIMED
