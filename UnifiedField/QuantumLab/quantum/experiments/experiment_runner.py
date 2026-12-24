"""Run, verify, and persist a reproducible experiment record."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import os
import tempfile
import uuid
from pathlib import Path

from ..bridge.api import analyze, attest, compile, execute, verify
from .provenance import sha256_json


def run_experiment(circuit: dict, *, backend: str = "simulator", shots: int = 1024,
                   seed: int = 369, output_dir: str | Path | None = None) -> dict:
    compiled = compile(circuit, backend=backend)
    result = execute(compiled, shots=shots, seed=seed)
    verification = verify(result)
    record = {
        "schema": "heavenzfire.quantum.experiment.v1",
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "backend": backend,
        "execution_mode": result["execution_mode"],
        "software_version": result["software_version"],
        "backend_version": result["backend_version"],
        "circuit": result["circuit"],
        "circuit_sha256": result["circuit_sha256"],
        "shots": shots,
        "seed": seed,
        "result": result,
        "analysis": analyze(result),
        "verification": verification,
    }
    record["experiment_id"] = sha256_json({
        "circuit_sha256": record["circuit_sha256"], "backend": backend,
        "shots": shots, "seed": seed, "software_version": record["software_version"]
    })[:24]
    if output_dir is not None:
        destination = Path(output_dir)
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / f"{record['experiment_id']}-{uuid.uuid4().hex}.json"
        fd, temporary_name = tempfile.mkstemp(prefix=target.name + ".", suffix=".tmp", dir=destination)
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(json.dumps(record, indent=2, sort_keys=True, ensure_ascii=False) + "\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary_name, target)
        except Exception:
            try:
                os.unlink(temporary_name)
            except FileNotFoundError:
                pass
            raise
        record["artifact_path"] = str(target)
        record["attestation"] = attest(record, artifacts=[str(target)])
    return record
