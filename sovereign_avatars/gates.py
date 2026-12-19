"""Fail-closed activation and production gates."""
from .ternary import Gate, aggregate_gate

CRITICAL = ("package_integrity", "provenance_integrity", "permission", "local_only", "asset_completeness")

def activation_gate(component_gates, *, package_integrity: bool, provenance_integrity: bool) -> Gate:
    if not package_integrity or not provenance_integrity:
        return Gate.BLOCK
    return aggregate_gate(component_gates)

def production_gate(component_gates, *, owner_go: bool, clearances: int, branch_config: bool = True) -> Gate:
    if branch_config or not owner_go or clearances <= 0:
        return Gate.BLOCK
    return aggregate_gate(component_gates)
