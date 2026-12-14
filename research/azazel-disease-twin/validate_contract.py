"""Fail-closed validation for Azazel research metadata; Python standard library only."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
CONTRACT_PATH = ROOT / "model-contract.json"
SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
FORBIDDEN = {"diagnosis", "prognosis", "treatment_selection",
             "patient_specific_dosing", "clinical_decision_support"}


def load_contract(path: Path = CONTRACT_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def validate_contract(data: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    if data.get("schema_version") != "1.0.0":
        errors.append("unsupported schema_version")
    if data.get("intended_use") != "research_only":
        errors.append("intended_use must be research_only")
    if data.get("data_policy", {}).get("allow_phi") is not False:
        errors.append("PHI must be prohibited")
    if data.get("data_policy", {}).get("allow_identifiable_genomic_data") is not False:
        errors.append("identifiable genomic data must be prohibited")
    if data.get("data_policy", {}).get("network_default") != "deny":
        errors.append("network access must default to deny")
    if not FORBIDDEN.issubset(set(data.get("prohibited_uses", []))):
        errors.append("all prohibited clinical uses must be declared")
    modules = data.get("modules")
    if not isinstance(modules, list) or not modules:
        errors.append("modules must be a non-empty list")
        modules = []
    module_ids = [m.get("id") for m in modules if isinstance(m, dict)]
    if len(module_ids) != len(set(module_ids)):
        errors.append("module IDs must be unique")
    for module in modules:
        if not isinstance(module, dict):
            errors.append("module entries must be objects")
            continue
        for section in ("states", "parameters"):
            entries = module.get(section)
            if not isinstance(entries, list) or not entries:
                errors.append(f"{module.get('id')}: {section} must be non-empty")
                continue
            for entry in entries:
                if not isinstance(entry, dict) or not entry.get("name") or not entry.get("unit"):
                    errors.append(f"{module.get('id')}: every {section} entry needs name and unit")
    for key in ("provenance_required", "experiment_required", "data_classes"):
        if not isinstance(data.get(key), list) or not data[key]:
            errors.append(f"{key} must be a non-empty list")
    if data.get("uncertainty_required") is not True:
        errors.append("uncertainty reporting must be required")
    if data.get("independent_validation_required_for_predictive_claims") is not True:
        errors.append("predictive claims require independent validation")
    return errors


def validate_provenance(record: dict[str, Any]) -> list[str]:
    required = load_contract()["provenance_required"]
    errors = [f"missing provenance field: {key}" for key in required
              if not record.get(key)]
    if record.get("sha256") and not SHA256_RE.fullmatch(str(record["sha256"])):
        errors.append("sha256 must be 64 hexadecimal characters")
    if record.get("data_class") not in load_contract()["data_classes"]:
        errors.append("unknown data_class")
    return errors


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


if __name__ == "__main__":
    problems = validate_contract(load_contract())
    if problems:
        raise SystemExit("\n".join(problems))
    print("PASS: research contract metadata and safety invariants")
