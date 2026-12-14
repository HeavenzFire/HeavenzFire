"""Read-only protocol facades for deterministic simulation; no live transport."""

from dataclasses import dataclass
from .policy import ProtocolPolicy
from .simulator import PlcSimulator


class ProtocolError(ValueError):
    """Malformed or unsupported protocol request."""


@dataclass(frozen=True)
class ModbusTcpReadAdapter:
    simulator: PlcSimulator
    policy: ProtocolPolicy = ProtocolPolicy(allow_modbus_tcp=True)

    def handle_read_request(self, frame: bytes) -> bytes:
        """Decode MBAP + function 03 request and return a simulated response.

        Input must be exactly one 12-byte Modbus/TCP ADU. Only function 03 is
        accepted. All writes and all other function codes fail closed.
        """
        if not self.policy.permits("modbus-tcp", "read"):
            raise ProtocolError("Modbus read disabled by policy")
        if len(frame) != 12:
            raise ProtocolError("expected exactly 12-byte read request")
        transaction_id = int.from_bytes(frame[0:2], "big")
        protocol_id = int.from_bytes(frame[2:4], "big")
        length = int.from_bytes(frame[4:6], "big")
        unit_id, function = frame[6], frame[7]
        if protocol_id != 0 or length != 6:
            raise ProtocolError("invalid MBAP protocol identifier or length")
        if function != 0x03:
            raise ProtocolError("only read-holding-registers (0x03) is supported")
        start = int.from_bytes(frame[8:10], "big")
        quantity = int.from_bytes(frame[10:12], "big")
        if not 1 <= quantity <= 125:
            raise ProtocolError("quantity must be in [1, 125]")
        try:
            registers = self.simulator.read_holding_registers(start, quantity)
        except (ValueError, KeyError) as exc:
            raise ProtocolError(str(exc)) from exc
        payload = bytes([function, quantity * 2]) + b"".join(v.to_bytes(2, "big") for v in registers)
        response_length = 1 + len(payload)
        return (transaction_id.to_bytes(2, "big") + b"\x00\x00" +
                response_length.to_bytes(2, "big") + bytes([unit_id]) + payload)


@dataclass(frozen=True)
class OpcUaReadOnlyAdapter:
    """Read-only OPC-UA-shaped facade; intentionally not a wire client."""
    simulator: PlcSimulator
    policy: ProtocolPolicy = ProtocolPolicy(allow_opcua=True)

    def read_value(self, node_id: str) -> object:
        if not self.policy.permits("opc-ua", "read"):
            raise ProtocolError("OPC-UA read disabled by policy")
        try:
            return self.simulator.read_node(node_id)
        except KeyError as exc:
            raise ProtocolError(str(exc)) from exc
