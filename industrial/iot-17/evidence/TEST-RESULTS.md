# IOT-17 Test Evidence

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/iot-17-industrial-plc`
- Test command: `PYTHONPATH=src python -m unittest discover -s tests -v`
- Runtime: Python 3 in the execution container
- Result: **8 tests passed, 0 failures, 0 errors** (observed locally on 2026-12-14).

Covered behaviors:
1. Modbus/TCP MBAP + function 0x03 simulated register response.
2. Write function rejection (function 0x06).
3. Invalid frame size and MBAP protocol identifier rejection.
4. Quantity bounds and unmapped-register rejection.
5. OPC-UA-shaped read-only simulator facade and unknown-node rejection.
6. Protocol policy deny-by-default and unconditional write denial.
7. Network segmentation deny-by-default, private CIDR allowlist, and out-of-range denial.
8. Public CIDR allowlist configuration rejection.

Limitations:
- These are deterministic in-process unit tests, not hardware-in-the-loop, PLC vendor conformance, network penetration, or safety certification tests.
- No Modbus socket transport or OPC-UA wire protocol implementation is included.
- Muse review and Zach approval have not been performed by this worker.
