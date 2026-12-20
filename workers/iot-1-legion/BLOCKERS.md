# Zach device-access blockers

No physical devices or Zach desktop were accessed by this worker. Before hardware integration:

1. Confirm the exact Zach-owned device inventory, model/revision, ownership and intended sensor functions.
2. Confirm OS/firmware versions, CPU/RAM/storage, available secure element/TPM and bootloader capabilities.
3. Confirm radios and protocols actually present (Ethernet, Wi-Fi, Thread, Zigbee, BLE, 802.15.4, etc.).
4. Provide a local test network/VLAN and confirm the intended broker/gateway host and interface. Keep listeners loopback-only until authorized.
5. Provide owner-generated device certificates/public-key fingerprints; private keys must be generated and retained on each device.
6. Identify the Zach-owned HTTPS origin, deployment method, service-worker scope and TLS configuration.
7. Identify firmware signing key custody, secure-boot support, anti-rollback counter and recovery procedure.
8. Confirm power-loss-safe storage, sensor sampling limits and safe actuator states.
9. Approve exact outbound destinations, if any. Default remains zero egress.
10. Supply representative sensor hardware for protocol interoperability, mesh partition/rejoin and OTA rollback tests.

Required acceptance evidence on hardware: authenticated MQTT and CoAP sessions; unknown/revoked device denial; firewall egress capture showing no unapproved destinations; offline continuity; replay/reconnect behavior; signed OTA success and tamper rejection; power-loss recovery; mesh partition/rejoin; and measured resource use.

Do not provide passwords, private keys or account credentials in chat or repository.
