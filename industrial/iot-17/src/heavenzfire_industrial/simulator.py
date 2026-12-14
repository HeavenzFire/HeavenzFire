"""Deterministic in-memory PLC simulator. No sockets, hardware, or I/O."""

from dataclasses import dataclass, field


@dataclass
class PlcSimulator:
    registers: dict[int, int] = field(default_factory=lambda: {0: 0, 1: 250, 2: 1})
    nodes: dict[str, object] = field(default_factory=lambda: {
        "ns=2;s=Line1.Temperature": 25.0,
        "ns=2;s=Line1.Running": False,
    })

    def read_holding_registers(self, start: int, quantity: int) -> tuple[int, ...]:
        if not 0 <= start <= 0xFFFF or not 1 <= quantity <= 125:
            raise ValueError("invalid holding-register range")
        if start + quantity > 0x10000:
            raise ValueError("holding-register range overflows address space")
        try:
            return tuple(self.registers[address] for address in range(start, start + quantity))
        except KeyError as exc:
            raise KeyError(f"unmapped simulated register: {exc.args[0]}") from exc

    def read_node(self, node_id: str) -> object:
        if node_id not in self.nodes:
            raise KeyError(f"unknown simulated node: {node_id}")
        return self.nodes[node_id]
