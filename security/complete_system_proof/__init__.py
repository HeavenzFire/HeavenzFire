"""Fail-closed ternary proof lane primitives; integration is not implied."""
from .gate import Decision, Evidence, Gate, DecisionRecord
from .verifier import verify_ledger, verify_payload_digest

__all__ = ["Decision", "Evidence", "Gate", "DecisionRecord",
           "verify_ledger", "verify_payload_digest"]
