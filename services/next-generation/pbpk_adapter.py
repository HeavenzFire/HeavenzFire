#!/usr/bin/env python3
"""Local PBPK endpoint adapter. EMULATION, NOT SIMULATION or human prediction."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import zachary_dakota_hulse_pbpk_living_topology as pbpk

def run(duration_h: float = 0.1, dt_h: float = 0.01) -> dict:
    if duration_h <= 0 or dt_h <= 0 or dt_h > duration_h:
        raise ValueError("duration and dt must be positive, with dt <= duration")
    result = pbpk.emulate(100.0, duration_h=duration_h, dt_h=dt_h)
    summary = {
        "model": "zachary_dakota_hulse_pbpk_living_topology",
        "model_type": result.get("model_type", "emulation_not_simulation"),
        "duration_h": result["duration_h"], "dt_h": result["dt_h"],
        "rows": len(result["rows"]), "dose_mg": result["dose_mg"],
        "Cmax_mg_L": result["Cmax_mg_L"], "Tmax_h": result["Tmax_h"],
        "AUC_mg_h_L": result["AUC_mg_h_L"],
        "mass_balance_error_mg": result["mass_balance_error_mg"],
        "human_measurement": False, "clinical_prediction": False
    }
    encoded = json.dumps(summary, sort_keys=True, separators=(",", ":"))
    summary["output_sha256"] = hashlib.sha256(encoded.encode("utf-8")).hexdigest()
    return summary

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--duration-h", type=float, default=0.1)
    parser.add_argument("--dt-h", type=float, default=0.01)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.duration_h, args.dt_h), sort_keys=True))
    except ValueError as error:
        parser.error(str(error))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
