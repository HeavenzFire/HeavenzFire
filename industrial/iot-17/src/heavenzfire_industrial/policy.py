"""Pure policy evaluation; this module never opens or configures a network."""

from dataclasses import dataclass, field
import ipaddress


@dataclass(frozen=True)
class ProtocolPolicy:
    allow_modbus_tcp: bool = False
    allow_opcua: bool = False
    allow_writes: bool = False

    def permits(self, protocol: str, operation: str) -> bool:
        if operation.lower() != "read":
            return False
        normalized = protocol.lower()
        return (normalized == "modbus-tcp" and self.allow_modbus_tcp) or (
            normalized == "opc-ua" and self.allow_opcua
        )


@dataclass
class NetworkSegmentationPolicy:
    """Deny by default; only explicit private lab networks may be permitted."""
    allowed_lab_cidrs: tuple[str, ...] = ()
    _networks: tuple[ipaddress._BaseNetwork, ...] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        parsed = tuple(ipaddress.ip_network(cidr, strict=True) for cidr in self.allowed_lab_cidrs)
        if any(not network.is_private for network in parsed):
            raise ValueError("only private lab CIDRs may be allowlisted")
        self._networks = parsed

    def permits(self, address: str) -> bool:
        ip = ipaddress.ip_address(address)
        return ip.is_private and any(ip in network for network in self._networks)
