# IOT-17 Industrial / PLC Adapter Safety Kit

Simulation-first reference implementation for authorized, Zach-owned lab equipment. This repository contribution is **not** a certified industrial control system and is not a production Modbus or OPC-UA network client.

## Safety boundary

- The included adapters operate only against in-process simulators and byte buffers; they open no sockets and perform no device discovery.
- Modbus support is deliberately limited to decoding a Modbus/TCP read-holding-registers request (function 0x03) and constructing a simulated response. Write functions are rejected.
- OPC-UA support is a typed, read-only node-value facade over a simulator. It does not implement the OPC-UA wire protocol, security policies, certificates, or session negotiation.
- Read-only behavior is the default and only behavior in this package. There is no write method.
- Network policy defaults to deny. Explicit private lab CIDRs can be allowlisted for future integration planning, but policy evaluation itself does not create a network connection.
- Safety-rated interlocks, independent emergency-stop circuits, PLC vendor validation, OT change control, and qualified engineering review remain mandatory before any real-world deployment.

## Quick start

Python 3.11+; no third-party dependencies:

```sh
python -m unittest discover -s tests -v
```

## Layout

- `src/heavenzfire_industrial/adapters.py`: bounded Modbus/TCP read decoder and read-only OPC-UA facade.
- `src/heavenzfire_industrial/policy.py`: deny-by-default segmentation and protocol policy.
- `src/heavenzfire_industrial/simulator.py`: deterministic in-memory PLC/register and OPC-UA node simulator.
- `tests/`: protocol bounds, safety defaults, segmentation, and simulator regression tests.

## Integration gate

Do not add live transport or write operations in this package without a separate threat model, OT architecture review, vendor-specific compatibility testing, safety case, isolated test cell, and explicit human approval. Keep enterprise IT and OT zones separated; use a broker/DMZ with narrowly scoped, monitored conduits rather than direct workstation-to-controller access. Never bridge safety networks to general-purpose networks.
