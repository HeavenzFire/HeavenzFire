#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Zachary Dakota Hulse — Unified PBPK Living Topology Engine.

Deterministic caffeine PBPK EMULATION, not a human prediction and not medical advice.
Standard library only. No network clients, telemetry, or external services.

Units: amounts mg; volumes L; time h; concentrations mg/L; flows/clearances L/h.

Parameter provenance and limitations
------------------------------------
Every numeric physiological parameter below is an illustrative MODEL ASSUMPTION.
None is measured for Zachary Dakota Hulse or any other individual.

Effective compartment volumes (L):
  gut_lumen=1.0, gut_tissue=1.0, liver=1.5, kidney=0.30, brain=1.4,
  fat=14.0, plasma=3.0, muscle=28.0, rest=8.0.
Body mass: 70 kg (illustrative assumption).

Perfusion flows (L/h), all assumptions:
  gut=18, liver_arterial=18, kidney=72, brain=42, fat=12,
  muscle=48, rest=30.

Tissue:plasma partition coefficients (illustrative calibration assumptions):
  gut_tissue=1.0, liver=1.0, kidney=1.0, brain=1.0,
  fat=0.70, muscle=0.70, rest=0.70.
  The 0.70 values are model calibration assumptions, not measured human values.
  With the stated compartment volumes, the corresponding equilibrium
  effective distribution volume is approximately 42.2 L (0.60 L/kg at the
  illustrative 70 kg body mass). This is a model bookkeeping estimate, not
  a clinically established value for an individual.

Absorption rate ka=1.20 /h (assumed first-order gut-lumen absorption).
Hepatic CYP1A2 effective clearance=7.50 L/h (assumed; unchanged from baseline).
Renal clearance=0.80 L/h (assumed); renal fraction context=0.16 (assumption,
reported descriptively and not applied as a second elimination multiplier).

Caffeine half-life is often summarized near 5 hours, with substantial
inter-individual variability; 3–7 hours is used as a broad contextual range.
That fact alone does not validate any compartment volume, flow, partition
coefficient, absorption rate, or clearance parameter. Plasma-only observations
cannot uniquely identify all of those parameters: multiple parameter sets can
produce similar plasma curves. Independent measurements and richer observations
would be required for parameter identification.

Reference-context checks (not clinical acceptance limits):
  oral Tmax 0.5–2.0 h; approximate 100 mg Cmax context 1–3 mg/L;
  terminal half-life 3–7 h. Formulation and individual variability matter.

Living Topology:
  Each saved state block has exactly three parents:
    1. previous state block (or distinct zero-state root for the first block),
    2. compartment/lineage anchor,
    3. genesis/owner anchor.
  Each of three local anchor shards stores a full state-payload replica,
  a distinct XOR stripe, the common XOR parity, and a replicated block record.
  One missing stripe can be reconstructed from the other two plus parity.
  This is local in-process redundancy, not independent physical-device redundancy.

Owner policy:
  Evidence gates only label/warn/log. Owner override remains available.
  Only Zachary Dakota Hulse can change the owner-controlled kill-switch flag.
  No gate refuses or disables execution.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple


OWNER = "Zachary Dakota Hulse"
ENGINE_NAME = "Zachary Dakota Hulse — Unified PBPK Living Topology Engine"
COMPOUND = "caffeine"

DEFAULT_DOSE_MG = 100.0
DEFAULT_DURATION_H = 36.0
DEFAULT_DT_H = 0.01
MASS_BALANCE_TOLERANCE_MG = 1e-5

REFERENCE_HALF_LIFE_H = (3.0, 7.0)
REFERENCE_TMAX_H = (0.5, 2.0)
REFERENCE_CMAX_100MG_MG_L = (1.0, 3.0)

PARAMETERS = {
    "body_mass_kg": 70.0,
    "volumes_L": {
        "gut_lumen": 1.0, "gut_tissue": 1.0, "liver": 1.5,
        "kidney": 0.30, "brain": 1.4, "fat": 14.0,
        "plasma": 3.0, "muscle": 28.0, "rest": 8.0,
    },
    "blood_flows_L_h": {
        "gut": 18.0, "liver_arterial": 18.0, "kidney": 72.0,
        "brain": 42.0, "fat": 12.0, "muscle": 48.0, "rest": 30.0,
    },
    "partition_coefficients": {
        "gut_tissue": 1.0, "liver": 1.0, "kidney": 1.0,
        "brain": 1.0, "fat": 0.70, "muscle": 0.70, "rest": 0.70,
    },
    "absorption_rate_per_h": 1.20,
    "hepatic_CYP1A2_clearance_L_h": 7.50,
    "renal_clearance_L_h": 0.80,
    "renal_fraction_assumption": 0.16,
}

COMPARTMENTS = (
    "gut_lumen", "gut_tissue", "liver", "kidney", "brain",
    "fat", "plasma", "muscle", "rest",
)


def canonical_json(value: object) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode("utf-8")


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def xor_bytes(left: bytes, right: bytes) -> bytes:
    width = max(len(left), len(right))
    a, b = left.ljust(width, b"\x00"), right.ljust(width, b"\x00")
    return bytes(x ^ y for x, y in zip(a, b))


def xor_three(a: bytes, b: bytes, c: bytes) -> bytes:
    return xor_bytes(xor_bytes(a, b), c)


def split_three(data: bytes) -> Tuple[bytes, bytes, bytes]:
    width = (len(data) + 2) // 3
    return data[:width], data[width:2 * width], data[2 * width:]


class OwnerControl:
    """Evidence labels never block execution; only the named owner controls stop state."""

    def __init__(self) -> None:
        self.owner = OWNER
        self.kill_switch_enabled = False
        self.audit_log: List[dict] = []

    def owner_override(self, reason: str) -> bool:
        self.audit_log.append({
            "owner": self.owner, "event": "OWNER_OVERRIDE",
            "reason": str(reason), "execution_blocked": False,
        })
        return True

    def evidence_gate(self, label: str, passed: bool) -> dict:
        record = {
            "owner": self.owner,
            "gate": str(label),
            "evidence_status": "+1" if passed else "0",
            "action": "LABEL_WARN_LOG_ONLY",
        }
        self.audit_log.append(record)
        return dict(record)

    def set_kill_switch(self, requester: str, enabled: bool) -> bool:
        if requester != OWNER:
            self.audit_log.append({
                "event": "UNAUTHORIZED_KILL_SWITCH_ATTEMPT",
                "requester": str(requester),
                "state_changed": False,
            })
            return False
        self.kill_switch_enabled = bool(enabled)
        self.audit_log.append({
            "owner": OWNER,
            "event": "OWNER_KILL_SWITCH_CHANGED",
            "enabled": self.kill_switch_enabled,
        })
        return True


@dataclass
class StateBlock:
    block_id: str
    owner: str
    sequence: int
    time_h: float
    parents: List[str]
    payload_hash: str
    state_hash: str
    payload: Dict[str, float]
    replicas: Dict[str, bytes]
    parity: bytes
    parity_lengths: Tuple[int, int, int]


class LivingTopologyLedger:
    """Append-only ledger with three-parent blocks and replicated/XOR-recoverable state."""

    SHARDS = ("anchor_A", "anchor_B", "anchor_C")

    def __init__(self) -> None:
        self.owner = OWNER
        self.blocks: Dict[str, StateBlock] = {}
        self.shards: Dict[str, Dict[str, dict]] = {name: {} for name in self.SHARDS}
        self.audit_log: List[dict] = []
        self.genesis_owner_anchor = self._anchor("GENESIS_OWNER_ANCHOR")
        self.lineage_anchor = self._anchor("COMPARTMENT_LINEAGE_ANCHOR")
        zero_state = {name: 0.0 for name in COMPARTMENTS}
        self.root_state_block = digest(canonical_json({
            "owner": OWNER, "root_state": zero_state,
            "meaning": "PREVIOUS_STATE_ROOT",
        }))

    def _anchor(self, label: str) -> str:
        anchor_id = digest(canonical_json({"owner": OWNER, "anchor": label}))
        self.audit_log.append({
            "event": "ANCHOR_CREATED", "label": label, "anchor_id": anchor_id,
        })
        return anchor_id

    def append_state(self, time_h: float, amounts_mg: Dict[str, float]) -> str:
        sequence = len(self.blocks)
        previous = (
            self.root_state_block if sequence == 0
            else next(reversed(self.blocks))
        )
        parents = [previous, self.lineage_anchor, self.genesis_owner_anchor]
        if len(parents) != 3 or len(set(parents)) != 3:
            raise ValueError("triangulated state block requires three distinct parents")

        payload = {name: float(amounts_mg[name]) for name in COMPARTMENTS}
        raw_payload = canonical_json(payload)
        payload_hash = digest(raw_payload)
        header = {
            "owner": OWNER, "sequence": sequence, "time_h": float(time_h),
            "parents": parents, "payload_hash": payload_hash,
        }
        block_id = digest(canonical_json(header))
        state_digest = digest(canonical_json({
            "header": header, "payload": payload,
        }))

        stripe_a, stripe_b, stripe_c = split_three(raw_payload)
        parity = xor_three(stripe_a, stripe_b, stripe_c)
        record = canonical_json({
            "header": header, "state_hash": state_digest, "payload": payload,
        })

        # Every shard has a complete payload replica and record, plus its own stripe
        # and the common parity. This supports replica recovery and one-stripe erasure.
        for shard_name, stripe in zip(self.SHARDS, (stripe_a, stripe_b, stripe_c)):
            self.shards[shard_name][block_id] = {
                "record": bytes(record),
                "replica": bytes(raw_payload),
                "stripe": bytes(stripe),
                "parity": bytes(parity),
                "lengths": (len(stripe_a), len(stripe_b), len(stripe_c)),
            }

        block = StateBlock(
            block_id=block_id, owner=OWNER, sequence=sequence,
            time_h=float(time_h), parents=parents,
            payload_hash=payload_hash, state_hash=state_digest,
            payload=dict(payload),
            replicas={name: bytes(raw_payload) for name in self.SHARDS},
            parity=bytes(parity),
            parity_lengths=(len(stripe_a), len(stripe_b), len(stripe_c)),
        )
        self.blocks[block_id] = block
        self.audit_log.append({
            "event": "STATE_BLOCK_APPENDED", "owner": OWNER,
            "block_id": block_id, "parents": list(parents),
            "state_hash": state_digest,
        })
        return block_id

    def _recover_payload_bytes(self, block_id: str) -> Optional[bytes]:
        shard_records = [
            self.shards[name].get(block_id) for name in self.SHARDS
        ]
        shard_records = [entry for entry in shard_records if entry is not None]

        # First choice: an intact full replica.
        for entry in shard_records:
            raw = entry.get("replica")
            if isinstance(raw, bytes):
                try:
                    if digest(raw) == self._payload_hash_from_record(block_id):
                        return raw
                except (KeyError, ValueError, TypeError):
                    pass

        # Second choice: reconstruct exactly one missing stripe using XOR parity.
        if len(shard_records) < 2:
            return None
        exemplar = shard_records[0]
        parity = exemplar.get("parity")
        lengths = exemplar.get("lengths")
        if not isinstance(parity, bytes) or not lengths or len(lengths) != 3:
            return None

        stripe_by_name = {}
        for name in self.SHARDS:
            entry = self.shards[name].get(block_id)
            if entry is not None and isinstance(entry.get("stripe"), bytes):
                stripe_by_name[name] = entry["stripe"]

        ordered = [stripe_by_name.get(name) for name in self.SHARDS]
        missing = [i for i, stripe in enumerate(ordered) if stripe is None]
        if len(missing) != 1:
            return None
        i = missing[0]
        others = [ordered[j] for j in range(3) if j != i]
        recovered = xor_three(parity, others[0], others[1])
        ordered[i] = recovered[:lengths[i]]
        raw = b"".join(ordered)
        if digest(raw) != self._payload_hash_from_record(block_id):
            return None
        return raw

    def _payload_hash_from_record(self, block_id: str) -> str:
        for shard_name in self.SHARDS:
            entry = self.shards[shard_name].get(block_id)
            if entry is not None and isinstance(entry.get("record"), bytes):
                record = json.loads(entry["record"].decode("utf-8"))
                return str(record["header"]["payload_hash"])
        raise KeyError(block_id)

    def verify(self, block_id: str) -> bool:
        block = self.blocks[block_id]
        if len(block.parents) != 3 or len(set(block.parents)) != 3:
            return False
        if digest(canonical_json(block.payload)) != block.payload_hash:
            return False
        header = {
            "owner": block.owner, "sequence": block.sequence,
            "time_h": block.time_h, "parents": block.parents,
            "payload_hash": block.payload_hash,
        }
        if digest(canonical_json(header)) != block.block_id:
            return False
        expected = digest(canonical_json({
            "header": header, "payload": block.payload,
        }))
        return expected == block.state_hash

    def recover_deleted_parent(self, block_id: str) -> bool:
        if block_id in self.blocks:
            return self.verify(block_id)
        record_bytes = None
        for shard_name in self.SHARDS:
            entry = self.shards[shard_name].get(block_id)
            if entry is not None and isinstance(entry.get("record"), bytes):
                record_bytes = entry["record"]
                break
        if record_bytes is None:
            return False

        record = json.loads(record_bytes.decode("utf-8"))
        header, payload = record["header"], record["payload"]
        raw_payload = canonical_json(payload)
        if digest(raw_payload) != header["payload_hash"]:
            return False
        a, b, c = split_three(raw_payload)
        restored = StateBlock(
            block_id=block_id, owner=header["owner"],
            sequence=int(header["sequence"]), time_h=float(header["time_h"]),
            parents=list(header["parents"]),
            payload_hash=header["payload_hash"],
            state_hash=record["state_hash"],
            payload={key: float(value) for key, value in payload.items()},
            replicas={name: bytes(raw_payload) for name in self.SHARDS},
            parity=xor_three(a, b, c),
            parity_lengths=(len(a), len(b), len(c)),
        )
        self.blocks[block_id] = restored
        if not self.verify(block_id):
            del self.blocks[block_id]
            return False
        self.audit_log.append({
            "event": "PARENT_BLOCK_RECOVERED", "block_id": block_id,
            "recovered_state_hash": restored.state_hash,
        })
        return True

    def recover_compartment_payload(self, block_id: str, compartment: str) -> bool:
        if compartment not in COMPARTMENTS:
            return False
        if block_id not in self.blocks and not self.recover_deleted_parent(block_id):
            return False
        block = self.blocks[block_id]
        raw = self._recover_payload_bytes(block_id)
        if raw is None or digest(raw) != block.payload_hash:
            return False
        recovered = json.loads(raw.decode("utf-8"))
        block.payload = {key: float(value) for key, value in recovered.items()}
        if not self.verify(block_id):
            return False
        self.audit_log.append({
            "event": "COMPARTMENT_PAYLOAD_RECOVERED",
            "block_id": block_id, "compartment": compartment,
            "payload_hash": block.payload_hash,
        })
        return True

    def delete_parent_for_test(self, block_id: str) -> None:
        del self.blocks[block_id]
        self.audit_log.append({
            "event": "TEST_FAULT_PARENT_BLOCK_DELETED", "block_id": block_id,
        })

    def delete_compartment_for_test(self, block_id: str, compartment: str) -> None:
        del self.blocks[block_id].payload[compartment]
        self.audit_log.append({
            "event": "TEST_FAULT_COMPARTMENT_DELETED",
            "block_id": block_id, "compartment": compartment,
        })

    def delete_replica_for_test(self, block_id: str, shard_name: str) -> None:
        del self.blocks[block_id].replicas[shard_name]
        del self.shards[shard_name][block_id]["replica"]
        self.audit_log.append({
            "event": "TEST_FAULT_REPLICA_DELETED",
            "block_id": block_id, "shard": shard_name,
        })


def effective_distribution_volume_l() -> float:
    """Equilibrium apparent volume implied by assumed tissue:plasma Kp values."""
    systemic = ("gut_tissue", "liver", "kidney", "brain", "fat", "muscle", "rest")
    return PARAMETERS["volumes_L"]["plasma"] + sum(
        PARAMETERS["volumes_L"][name]
        * PARAMETERS["partition_coefficients"][name]
        for name in systemic
    )


def concentrations(amounts: List[float]) -> Dict[str, float]:
    return {
        name: amounts[index] / PARAMETERS["volumes_L"][name]
        for index, name in enumerate(COMPARTMENTS)
    }


def derivatives_augmented(state: List[float]) -> List[float]:
    """Nine compartment amount derivatives plus cumulative hepatic/renal elimination."""
    amounts = state[:len(COMPARTMENTS)]
    c = concentrations(amounts)
    d = {name: 0.0 for name in COMPARTMENTS}

    absorption = PARAMETERS["absorption_rate_per_h"] * amounts[
        COMPARTMENTS.index("gut_lumen")
    ]
    d["gut_lumen"] -= absorption
    d["gut_tissue"] += absorption

    portal = (
        PARAMETERS["blood_flows_L_h"]["gut"]
        * c["gut_tissue"]
        / PARAMETERS["partition_coefficients"]["gut_tissue"]
    )
    d["gut_tissue"] -= portal
    d["liver"] += portal

    liver_exchange = PARAMETERS["blood_flows_L_h"]["liver_arterial"] * (
        c["plasma"]
        - c["liver"] / PARAMETERS["partition_coefficients"]["liver"]
    )
    d["liver"] += liver_exchange
    d["plasma"] -= liver_exchange

    hepatic = PARAMETERS["hepatic_CYP1A2_clearance_L_h"] * c["liver"]
    d["liver"] -= hepatic

    for organ in ("kidney", "brain", "fat", "muscle", "rest"):
        exchange = PARAMETERS["blood_flows_L_h"][organ] * (
            c["plasma"]
            - c[organ] / PARAMETERS["partition_coefficients"][organ]
        )
        d[organ] += exchange
        d["plasma"] -= exchange

    renal = PARAMETERS["renal_clearance_L_h"] * c["plasma"]
    d["plasma"] -= renal

    return [d[name] for name in COMPARTMENTS] + [hepatic, renal]


def rk4_step(state: List[float], dt_h: float) -> List[float]:
    k1 = derivatives_augmented(state)
    y2 = [value + dt_h * slope / 2 for value, slope in zip(state, k1)]
    k2 = derivatives_augmented(y2)
    y3 = [value + dt_h * slope / 2 for value, slope in zip(state, k2)]
    k3 = derivatives_augmented(y3)
    y4 = [value + dt_h * slope for value, slope in zip(state, k3)]
    k4 = derivatives_augmented(y4)
    return [
        value + dt_h * (a + 2 * b + 2 * c + d) / 6
        for value, a, b, c, d in zip(state, k1, k2, k3, k4)
    ]


def terminal_half_life(rows: List[dict], tail_window_h: float = 8.0) -> Optional[float]:
    end_time = rows[-1]["time_h"]
    tail = [
        (row["time_h"], row["concentrations_mg_L"]["plasma"])
        for row in rows
        if row["time_h"] >= end_time - tail_window_h
        and row["concentrations_mg_L"]["plasma"] > 1e-12
    ]
    if len(tail) < 3:
        return None
    xs = [item[0] for item in tail]
    ys = [math.log(item[1]) for item in tail]
    xbar, ybar = sum(xs) / len(xs), sum(ys) / len(ys)
    denominator = sum((x - xbar) ** 2 for x in xs)
    if denominator == 0:
        return None
    slope = sum((x - xbar) * (y - ybar) for x, y in zip(xs, ys)) / denominator
    return math.log(2.0) / -slope if slope < 0 else None


def emulate(
    dose_mg: float = DEFAULT_DOSE_MG,
    duration_h: float = DEFAULT_DURATION_H,
    dt_h: float = DEFAULT_DT_H,
    ledger: Optional[LivingTopologyLedger] = None,
) -> dict:
    if dose_mg <= 0 or duration_h <= 0 or dt_h <= 0:
        raise ValueError("dose, duration, and time step must be positive")
    steps_float = duration_h / dt_h
    steps = round(steps_float)
    if not math.isclose(steps * dt_h, duration_h, rel_tol=0.0, abs_tol=1e-9):
        raise ValueError("duration_h must be an integer multiple of dt_h")

    state = [0.0] * (len(COMPARTMENTS) + 2)
    state[COMPARTMENTS.index("gut_lumen")] = float(dose_mg)
    rows: List[dict] = []
    block_ids: List[str] = []

    for step in range(steps + 1):
        time_h = step * dt_h
        amounts = state[:len(COMPARTMENTS)]
        c = concentrations(amounts)
        hepatic_rate = PARAMETERS["hepatic_CYP1A2_clearance_L_h"] * c["liver"]
        renal_rate = PARAMETERS["renal_clearance_L_h"] * c["plasma"]
        row = {
            "time_h": time_h,
            "amounts_mg": dict(zip(COMPARTMENTS, amounts)),
            "concentrations_mg_L": c,
            "hepatic_metabolism_mg_h": hepatic_rate,
            "renal_excretion_mg_h": renal_rate,
        }
        rows.append(row)
        if ledger is not None:
            block_ids.append(ledger.append_state(time_h, row["amounts_mg"]))
        if step < steps:
            state = rk4_step(state, dt_h)
            state[:len(COMPARTMENTS)] = [
                0.0 if -1e-10 < amount < 0.0 else amount
                for amount in state[:len(COMPARTMENTS)]
            ]

    plasma = [row["concentrations_mg_L"]["plasma"] for row in rows]
    peak_index = max(range(len(plasma)), key=plasma.__getitem__)
    auc = sum(
        (plasma[index] + plasma[index + 1]) * 0.5 * dt_h
        for index in range(len(plasma) - 1)
    )
    remaining = sum(state[:len(COMPARTMENTS)])
    hepatic_eliminated, renal_eliminated = state[-2], state[-1]
    mass_error = dose_mg - remaining - hepatic_eliminated - renal_eliminated

    return {
        "owner": OWNER,
        "compound": COMPOUND,
        "dose_mg": float(dose_mg),
        "duration_h": duration_h,
        "dt_h": dt_h,
        "effective_distribution_volume_L": effective_distribution_volume_l(),
        "rows": rows,
        "block_ids": block_ids,
        "Cmax_mg_L": plasma[peak_index],
        "Tmax_h": rows[peak_index]["time_h"],
        "AUC_mg_h_L": auc,
        "terminal_half_life_h": terminal_half_life(rows),
        "initial_mass_mg": float(dose_mg),
        "remaining_mass_mg": remaining,
        "hepatic_eliminated_mg": hepatic_eliminated,
        "renal_eliminated_mg": renal_eliminated,
        "mass_balance_error_mg": mass_error,
    }


def ptah_speech(result: dict, index: int = -1) -> str:
    """Deterministic numerical narration; no consciousness or person-state claim."""
    rows = result["rows"]
    row = rows[index]
    c = row["concentrations_mg_L"]
    if index > 0:
        previous = rows[index - 1]["concentrations_mg_L"]["plasma"]
        trend = (
            "RISING" if c["plasma"] > previous
            else "FALLING" if c["plasma"] < previous
            else "STABLE"
        )
    else:
        trend = "INITIAL"
    return (
        f"{OWNER}. Model time {row['time_h']:.3f} h; "
        f"oral caffeine dose {result['dose_mg']:.3f} mg. "
        f"Plasma {c['plasma']:.7f} mg/L, trend {trend}. "
        f"Gut lumen {c['gut_lumen']:.7f}; gut tissue {c['gut_tissue']:.7f}; "
        f"liver {c['liver']:.7f}; kidney {c['kidney']:.7f}; "
        f"brain {c['brain']:.7f}; fat {c['fat']:.7f}; "
        f"muscle {c['muscle']:.7f}; rest {c['rest']:.7f} mg/L. "
        f"Hepatic CYP1A2 metabolism {row['hepatic_metabolism_mg_h']:.7f} mg/h; "
        f"renal excretion {row['renal_excretion_mg_h']:.7f} mg/h. "
        f"Model Cmax {result['Cmax_mg_L']:.7f} mg/L at "
        f"{result['Tmax_h']:.3f} h; AUC {result['AUC_mg_h_L']:.7f} mg*h/L. "
        "Model outputs only; not measurements, medical advice, or human predictions."
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=ENGINE_NAME)
    parser.add_argument("--dose-mg", type=float, default=DEFAULT_DOSE_MG)
    parser.add_argument("--duration-h", type=float, default=DEFAULT_DURATION_H)
    parser.add_argument("--dt-h", type=float, default=DEFAULT_DT_H)
    args = parser.parse_args()

    ledger = LivingTopologyLedger()
    result = emulate(args.dose_mg, args.duration_h, args.dt_h, ledger)
    summary = {
        key: value for key, value in result.items()
        if key not in ("rows", "block_ids")
    }
    print(json.dumps(summary, indent=2))
    print("\nPTAH — LIVE NUMERICAL STATE\n" + ptah_speech(result))
    if result["block_ids"]:
        last_id = result["block_ids"][-1]
        print(
            f"\nLiving Topology blocks={len(ledger.blocks)} "
            f"last_block_verified={ledger.verify(last_id)}"
        )
    print(f"\nOwner: {OWNER}")
    print("Production status: descriptive; local owner verification required.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
