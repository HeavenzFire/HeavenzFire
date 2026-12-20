#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Zachary Dakota Hulse — Unified PBPK Living Topology Engine.

Deterministic multi-compound PBPK EMULATION, not a human prediction and not medical advice.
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

Methotrexate extension (descriptive emulation only):
  Default 10 mg oral input is a numerical MODEL ASSUMPTION chosen as a round,
  small single-dose bookkeeping case; it is not a pediatric oncology regimen,
  patient dose, or dosing recommendation. Oral bioavailability 0.60,
  ka=1.00 /h, renal clearance=5.00 L/h, lumped minor hepatic clearance=0.25 L/h
  are assumptions. Optional tumor assumptions: volume 0.50 L, perfusion
  0.10 L/h, tumor:plasma partition 1.20; reporting threshold 0.01 mg/L.
  Pediatric leukemia label context includes Cmax 0.11–2.3 micromolar after
  20 mg/m2, Tmax 0.67–4 h after 15 mg/m2, and terminal half-life 0.7–5.8 h.
  Low-dose labeling also reports half-life around 3–10 h and oral peak
  0.75–6 h. These contexts are not dose-matched, clinical limits, or validation.
  Sources: DailyMed methotrexate labeling, https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=2609da8f-80dc-448e-8eba-35d11488ce7f
  FDA label, https://www.accessdata.fda.gov/drugsatfda_docs/label/2026/008085s072lbl.pdf
  Not modeled: intracellular polyglutamation, folate-pathway dynamics,
  leucovorin rescue, transporter genetics, nonlinear renal tubular transport,
  enterohepatic recirculation, or active metabolites.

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

@dataclass(frozen=True)
class CompoundSpec:
    """Compound parameters with explicit provenance labels; none are person-specific."""
    name: str
    default_dose_mg: float
    absorption_rate_per_h: float
    hepatic_enzyme: str
    hepatic_clearance_L_h: float
    renal_clearance_L_h: float
    partition_coefficients: Dict[str, float]
    reference_context: Dict[str, Tuple[float, float]]
    provenance: Dict[str, str]
    inhibition_ki_mg_L: float
    oral_bioavailability: float = 1.0


# Registry values are illustrative assumptions unless explicitly marked
# literature-context. Context ranges are broad orientation, not clinical limits.
COMPOUND_REGISTRY: Dict[str, CompoundSpec] = {
    "caffeine": CompoundSpec(
        name="caffeine", default_dose_mg=100.0,
        absorption_rate_per_h=1.20, hepatic_enzyme="CYP1A2",
        hepatic_clearance_L_h=7.50, renal_clearance_L_h=0.80,
        partition_coefficients=dict(PARAMETERS["partition_coefficients"]),
        reference_context={
            "Cmax_mg_L": (1.0, 3.0), "Tmax_h": (0.5, 2.0),
            "terminal_half_life_h": (3.0, 7.0),
        },
        provenance={
            "dose": "assumption",
            "absorption_rate": "assumption",
            "hepatic_clearance": "assumption",
            "renal_clearance": "assumption",
            "partition_coefficients": "assumption",
            "reference_context": "literature-context",
            "inhibition_Ki": "assumption",
        },
        inhibition_ki_mg_L=5.0,
    ),
    "theophylline": CompoundSpec(
        name="theophylline", default_dose_mg=200.0,
        absorption_rate_per_h=1.00, hepatic_enzyme="CYP1A2",
        hepatic_clearance_L_h=3.50, renal_clearance_L_h=0.50,
        partition_coefficients=dict(PARAMETERS["partition_coefficients"]),
        reference_context={
            "Cmax_mg_L": (2.0, 10.0), "Tmax_h": (0.5, 3.0),
            "terminal_half_life_h": (4.0, 12.0),
        },
        provenance={
            "dose": "assumption",
            "absorption_rate": "assumption",
            "hepatic_clearance": "assumption",
            "renal_clearance": "assumption",
            "partition_coefficients": "assumption",
            "reference_context": "literature-context",
            "inhibition_Ki": "assumption",
        },
        inhibition_ki_mg_L=5.0,
    ),
    "methotrexate": CompoundSpec(
        name="methotrexate", default_dose_mg=10.0,
        absorption_rate_per_h=1.00, hepatic_enzyme="lumped_minor_hepatic",
        hepatic_clearance_L_h=0.25, renal_clearance_L_h=5.00,
        partition_coefficients=dict(PARAMETERS["partition_coefficients"]),
        reference_context={
            "Cmax_mg_L": (0.05, 1.05),
            "Tmax_h": (0.67, 6.0),
            "terminal_half_life_h": (0.7, 10.0),
        },
        provenance={
            "dose": "assumption", "oral_bioavailability": "assumption",
            "absorption_rate": "assumption", "hepatic_clearance": "assumption",
            "renal_clearance": "assumption", "partition_coefficients": "assumption",
            "reference_context": "literature-context", "tumor_volume": "assumption",
            "tumor_perfusion_flow": "assumption", "tumor_partition_coefficient": "assumption",
            "tumor_threshold": "assumption",
            "reference_context_source": "FDA/DailyMed methotrexate labeling",
        },
        inhibition_ki_mg_L=5.0, oral_bioavailability=0.60,
    ),
}

METHOTREXATE_TUMOR = {
    "volume_L": 0.50,
    "perfusion_flow_L_h": 0.10,
    "partition_coefficient": 1.20,
    "concentration_threshold_mg_L": 0.01,
}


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

        payload = {str(name): float(value) for name, value in sorted(amounts_mg.items())}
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
        # Logical compartment names resolve both legacy keys ("brain") and
        # compound-prefixed keys ("methotrexate__brain"). Tumor is optional.
        if compartment not in (*COMPARTMENTS, "tumor"):
            return False
        if block_id not in self.blocks and not self.recover_deleted_parent(block_id):
            return False
        block = self.blocks[block_id]
        raw = self._recover_payload_bytes(block_id)
        if raw is None or digest(raw) != block.payload_hash:
            return False
        recovered = json.loads(raw.decode("utf-8"))
        matching_keys = [
            key for key in recovered
            if key == compartment or key.endswith(f"__{compartment}")
        ]
        if not matching_keys:
            return False
        block.payload = {key: float(value) for key, value in recovered.items()}
        if not self.verify(block_id):
            return False
        self.audit_log.append({
            "event": "COMPARTMENT_PAYLOAD_RECOVERED",
            "block_id": block_id, "compartment": compartment,
            "recovered_keys": matching_keys,
            "payload_hash": block.payload_hash,
        })
        return True

    def delete_parent_for_test(self, block_id: str) -> None:
        del self.blocks[block_id]
        self.audit_log.append({
            "event": "TEST_FAULT_PARENT_BLOCK_DELETED", "block_id": block_id,
        })

    def delete_compartment_for_test(self, block_id: str, compartment: str) -> None:
        payload = self.blocks[block_id].payload
        matching_keys = [
            key for key in payload
            if key == compartment or key.endswith(f"__{compartment}")
        ]
        if not matching_keys:
            raise KeyError(compartment)
        for key in matching_keys:
            del payload[key]
        self.audit_log.append({
            "event": "TEST_FAULT_COMPARTMENT_DELETED",
            "block_id": block_id, "compartment": compartment,
            "deleted_keys": matching_keys,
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



def _multi_derivatives(
    states: Dict[str, List[float]],
    specs: Dict[str, CompoundSpec],
    interaction_enabled: bool,
    tumor_enabled: bool = False,
) -> Dict[str, List[float]]:
    """Coupled nine-compartment amounts plus cumulative hepatic/renal elimination."""
    liver_c = {
        name: values[COMPARTMENTS.index("liver")]
        / PARAMETERS["volumes_L"]["liver"]
        for name, values in states.items()
    }
    derivatives: Dict[str, List[float]] = {}
    for name, state in states.items():
        spec = specs[name]
        amounts = state[:len(COMPARTMENTS)]
        c = {
            compartment: amounts[index] / PARAMETERS["volumes_L"][compartment]
            for index, compartment in enumerate(COMPARTMENTS)
        }
        d = {compartment: 0.0 for compartment in COMPARTMENTS}
        absorption = spec.absorption_rate_per_h * amounts[0]
        d["gut_lumen"] -= absorption
        d["gut_tissue"] += absorption
        portal = (
            PARAMETERS["blood_flows_L_h"]["gut"] * c["gut_tissue"]
            / spec.partition_coefficients["gut_tissue"]
        )
        d["gut_tissue"] -= portal
        d["liver"] += portal
        liver_exchange = PARAMETERS["blood_flows_L_h"]["liver_arterial"] * (
            c["plasma"] - c["liver"] / spec.partition_coefficients["liver"]
        )
        d["liver"] += liver_exchange
        d["plasma"] -= liver_exchange
        other_liver = sum(value for other, value in liver_c.items() if other != name)
        inhibition = (
            1.0 + other_liver / spec.inhibition_ki_mg_L
            if interaction_enabled and spec.hepatic_enzyme == "CYP1A2" else 1.0
        )
        effective_clearance = spec.hepatic_clearance_L_h / inhibition
        hepatic = effective_clearance * c["liver"]
        d["liver"] -= hepatic
        for organ in ("kidney", "brain", "fat", "muscle", "rest"):
            exchange = PARAMETERS["blood_flows_L_h"][organ] * (
                c["plasma"] - c[organ] / spec.partition_coefficients[organ]
            )
            d[organ] += exchange
            d["plasma"] -= exchange
        renal = spec.renal_clearance_L_h * c["plasma"]
        d["plasma"] -= renal
        values = [d[compartment] for compartment in COMPARTMENTS]
        if tumor_enabled and name == "methotrexate":
            tumor_amount = state[len(COMPARTMENTS)]
            tumor_concentration = tumor_amount / METHOTREXATE_TUMOR["volume_L"]
            tumor_exchange = METHOTREXATE_TUMOR["perfusion_flow_L_h"] * (
                c["plasma"]
                - tumor_concentration / METHOTREXATE_TUMOR["partition_coefficient"]
            )
            d["plasma"] -= tumor_exchange
            values[COMPARTMENTS.index("plasma")] = d["plasma"]
            values.append(tumor_exchange)
        values.extend([hepatic, renal])
        derivatives[name] = values
    return derivatives


def _rk4_multi_step(
    states: Dict[str, List[float]],
    specs: Dict[str, CompoundSpec],
    dt_h: float,
    interaction_enabled: bool,
    tumor_enabled: bool = False,
) -> Dict[str, List[float]]:
    k1 = _multi_derivatives(states, specs, interaction_enabled, tumor_enabled)
    def shifted(base, slopes, factor):
        return {
            name: [v + dt_h * factor * slope for v, slope in zip(base[name], slopes[name])]
            for name in base
        }
    k2 = _multi_derivatives(shifted(states, k1, 0.5), specs, interaction_enabled, tumor_enabled)
    k3 = _multi_derivatives(shifted(states, k2, 0.5), specs, interaction_enabled, tumor_enabled)
    k4 = _multi_derivatives(shifted(states, k3, 1.0), specs, interaction_enabled, tumor_enabled)
    return {
        name: [
            value + dt_h * (a + 2*b + 2*c + d) / 6
            for value, a, b, c, d in zip(states[name], k1[name], k2[name], k3[name], k4[name])
        ]
        for name in states
    }


def multi_emulate(
    doses_mg: Optional[Dict[str, float]] = None,
    duration_h: float = DEFAULT_DURATION_H,
    dt_h: float = DEFAULT_DT_H,
    interaction_enabled: bool = True,
    ledger: Optional[LivingTopologyLedger] = None,
    tumor_enabled: bool = False,
) -> dict:
    """Emulate registry compounds; optional methotrexate tumor state is descriptive only."""
    # Preserve the pre-methotrexate default compound set; new compounds are opt-in.
    doses = dict(doses_mg or {
        "caffeine": COMPOUND_REGISTRY["caffeine"].default_dose_mg,
        "theophylline": COMPOUND_REGISTRY["theophylline"].default_dose_mg,
    })
    if not doses or any(name not in COMPOUND_REGISTRY for name in doses):
        raise ValueError("doses must name one or more registered compounds")
    if any(value <= 0 for value in doses.values()) or duration_h <= 0 or dt_h <= 0:
        raise ValueError("dose, duration, and time step must be positive")
    steps = round(duration_h / dt_h)
    if not math.isclose(steps * dt_h, duration_h, rel_tol=0.0, abs_tol=1e-9):
        raise ValueError("duration_h must be an integer multiple of dt_h")
    specs = {name: COMPOUND_REGISTRY[name] for name in doses}
    states = {}
    for name, dose in doses.items():
        spec = specs[name]
        has_tumor = tumor_enabled and name == "methotrexate"
        state = [0.0] * (len(COMPARTMENTS) + (3 if has_tumor else 2))
        state[COMPARTMENTS.index("gut_lumen")] = float(dose) * spec.oral_bioavailability
        states[name] = state
    rows: List[dict] = []
    block_ids: List[str] = []
    for step in range(steps + 1):
        time_h = step * dt_h
        compounds = {}
        ledger_payload = {}
        for name, state in states.items():
            amounts = state[:len(COMPARTMENTS)]
            c = {
                compartment: amounts[index] / PARAMETERS["volumes_L"][compartment]
                for index, compartment in enumerate(COMPARTMENTS)
            }
            has_tumor = tumor_enabled and name == "methotrexate"
            if has_tumor:
                c["tumor"] = state[len(COMPARTMENTS)] / METHOTREXATE_TUMOR["volume_L"]
            compounds[name] = {
                "amounts_mg": dict(zip(COMPARTMENTS, amounts)),
                "concentrations_mg_L": c,
                "hepatic_metabolism_mg_h": _multi_derivatives(
                    states, specs, interaction_enabled, tumor_enabled
                )[name][-2],
                "renal_excretion_mg_h": specs[name].renal_clearance_L_h * c["plasma"],
            }
            ledger_payload.update({
                f"{name}__{compartment}": float(amounts[index])
                for index, compartment in enumerate(COMPARTMENTS)
            })
            if has_tumor:
                ledger_payload[f"{name}__tumor"] = float(state[len(COMPARTMENTS)])
        rows.append({
            "time_h": time_h,
            "compounds": compounds,
            "interaction_enabled": bool(interaction_enabled),
        })
        if ledger is not None:
            block_ids.append(ledger.append_state(time_h, ledger_payload))
        if step < steps:
            states = _rk4_multi_step(states, specs, dt_h, interaction_enabled, tumor_enabled)
            for state in states.values():
                state[:len(COMPARTMENTS)] = [
                    0.0 if -1e-10 < amount < 0.0 else amount
                    for amount in state[:len(COMPARTMENTS)]
                ]
    results = {}
    for name, dose in doses.items():
        spec = specs[name]
        plasma = [row["compounds"][name]["concentrations_mg_L"]["plasma"] for row in rows]
        peak = max(range(len(plasma)), key=plasma.__getitem__)
        auc = sum(
            (plasma[i] + plasma[i + 1]) * 0.5 * dt_h
            for i in range(len(plasma) - 1)
        )
        has_tumor = tumor_enabled and name == "methotrexate"
        remaining = sum(states[name][:len(COMPARTMENTS)])
        if has_tumor:
            remaining += states[name][len(COMPARTMENTS)]
        hepatic, renal = states[name][-2], states[name][-1]
        unabsorbed = float(dose) * (1.0 - spec.oral_bioavailability)
        mass_error = dose - remaining - hepatic - renal - unabsorbed
        results[name] = {
            "dose_mg": float(dose),
            "Cmax_mg_L": plasma[peak],
            "Tmax_h": rows[peak]["time_h"],
            "AUC_mg_h_L": auc,
            "terminal_half_life_h": terminal_half_life([
                {
                    "time_h": row["time_h"],
                    "concentrations_mg_L": row["compounds"][name]["concentrations_mg_L"],
                } for row in rows
            ]),
            "remaining_mass_mg": remaining,
            "unabsorbed_mass_mg": unabsorbed,
            "hepatic_eliminated_mg": hepatic,
            "renal_eliminated_mg": renal,
            "mass_balance_error_mg": mass_error,
            "reference_context": dict(spec.reference_context),
            "parameter_provenance": dict(spec.provenance),
        }
        if has_tumor:
            tumor_values = [row["compounds"][name]["concentrations_mg_L"]["tumor"] for row in rows]
            tumor_auc = sum((tumor_values[i] + tumor_values[i + 1]) * 0.5 * dt_h for i in range(len(tumor_values) - 1))
            threshold = METHOTREXATE_TUMOR["concentration_threshold_mg_L"]
            time_above = 0.0
            for i in range(len(tumor_values) - 1):
                left, right = tumor_values[i], tumor_values[i + 1]
                if left >= threshold and right >= threshold:
                    time_above += dt_h
                elif left < threshold <= right and right != left:
                    time_above += dt_h * (right - threshold) / (right - left)
                elif right < threshold <= left and right != left:
                    time_above += dt_h * (left - threshold) / (left - right)
            tumor_peak = max(range(len(tumor_values)), key=tumor_values.__getitem__)
            results[name]["tumor_metrics"] = {
                "Cmax_mg_L": tumor_values[tumor_peak],
                "Tmax_h": rows[tumor_peak]["time_h"],
                "AUC_mg_h_L": tumor_auc,
                "tumor_to_plasma_AUC_ratio": tumor_auc / auc if auc > 0 else math.nan,
                "time_above_threshold_h": time_above,
                "threshold_mg_L": threshold,
                "threshold_provenance": "assumption",
                "parameter_assumptions": dict(METHOTREXATE_TUMOR),
                "efficacy_claim": False,
            }
    return {
        "owner": OWNER,
        "model_type": "emulation_not_simulation",
        "interaction_enabled": bool(interaction_enabled),
        "interaction_model": "CL_eff_i = CL_base_i / (1 + C_liver_other / Ki_i)",
        "compounds": results,
        "rows": rows,
        "block_ids": block_ids,
        "duration_h": duration_h,
        "dt_h": dt_h,
    }


def multi_ptah_speech(result: dict, index: int = -1) -> str:
    """Deterministic numerical narration from model state; no consciousness claim."""
    rows = result["rows"]
    resolved_index = index if index >= 0 else len(rows) + index
    row = rows[resolved_index]
    parts = [
        f"{OWNER}. Model time {row['time_h']:.3f} h; "
        f"CYP1A2 competitive interaction {'ON' if result['interaction_enabled'] else 'OFF'}."
    ]
    for name, data in row["compounds"].items():
        c = data["concentrations_mg_L"]
        if resolved_index > 0:
            previous = rows[resolved_index - 1]["compounds"][name]["concentrations_mg_L"]["plasma"]
            trend = "RISING" if c["plasma"] > previous else "FALLING" if c["plasma"] < previous else "STABLE"
        else:
            trend = "INITIAL"
        enzyme = COMPOUND_REGISTRY[name].hepatic_enzyme
        hepatic_label = (
            "hepatic CYP1A2 rate" if enzyme == "CYP1A2"
            else "hepatic rate (minor route)"
        )
        parts.append(
            f"{name}: plasma {c['plasma']:.7f} mg/L ({trend}), "
            f"liver {c['liver']:.7f} mg/L, kidney {c['kidney']:.7f} mg/L, "
            f"brain {c['brain']:.7f} mg/L, "
            f"{hepatic_label} {data['hepatic_metabolism_mg_h']:.7f} mg/h, "
            f"renal rate {data['renal_excretion_mg_h']:.7f} mg/h."
        )
        if "tumor" in c:
            metrics = result["compounds"][name]["tumor_metrics"]
            parts.append(
                f"tumor {c['tumor']:.7f} mg/L; tumor Cmax "
                f"{metrics['Cmax_mg_L']:.7f} mg/L at {metrics['Tmax_h']:.3f} h; "
                f"tumor AUC {metrics['AUC_mg_h_L']:.7f} mg*h/L; "
                f"tumor-to-plasma AUC ratio {metrics['tumor_to_plasma_AUC_ratio']:.7f}; "
                f"time above assumed threshold {metrics['time_above_threshold_h']:.3f} h."
            )
    parts.append("Model outputs only; not measurements, medical advice, or human predictions.")
    return " ".join(parts)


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
    parser.add_argument("--interaction", choices=("on", "off"), default="on")
    parser.add_argument("--include-methotrexate", action="store_true")
    parser.add_argument("--tumor", action="store_true", help="enable assumed methotrexate tumor compartment")
    args = parser.parse_args()

    ledger = LivingTopologyLedger()
    doses = {
        "caffeine": args.dose_mg,
        "theophylline": COMPOUND_REGISTRY["theophylline"].default_dose_mg,
    }
    if args.include_methotrexate or args.tumor:
        doses["methotrexate"] = COMPOUND_REGISTRY["methotrexate"].default_dose_mg
    result = multi_emulate(
        doses, args.duration_h, args.dt_h, args.interaction == "on", ledger,
        tumor_enabled=args.tumor,
    )
    summary = {key: value for key, value in result.items() if key not in ("rows", "block_ids")}
    print(json.dumps(summary, indent=2))
    print("\nPTAH — LIVE MULTI-COMPOUND STATE\n" + multi_ptah_speech(result))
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
