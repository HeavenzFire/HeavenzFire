"""Small deterministic inference, signed model OTA, and bounded FL helpers.

No networking, telemetry, shell execution, or device discovery is performed here.
The caller supplies model bytes, trusted keys, and locally collected updates.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Sequence


class ModelPackageError(ValueError):
    """A model package failed integrity, authenticity, or version validation."""


def _canonical(value: dict) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False).encode("utf-8")


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_model(model_bytes: bytes) -> dict:
    """Load a compact JSON linear model; reject malformed or unbounded tensors."""
    try:
        model = json.loads(model_bytes)
        weights = model["weights"]
        scales = model["scales"]
        bias = model["bias"]
        if not isinstance(weights, list) or not weights or len(weights) > 4096:
            raise ValueError("weights must contain 1..4096 rows")
        width = len(weights[0])
        if width < 1 or width > 4096 or any(len(row) != width for row in weights):
            raise ValueError("weights must be a bounded rectangular matrix")
        if len(scales) != len(weights) or len(bias) != len(weights):
            raise ValueError("output dimensions do not match")
        for row in weights:
            if any(type(v) is not int or v < -128 or v > 127 for v in row):
                raise ValueError("weights must be signed int8 values")
        if any(not math.isfinite(float(v)) or float(v) <= 0 for v in scales):
            raise ValueError("scales must be finite positive values")
        if any(not math.isfinite(float(v)) for v in bias):
            raise ValueError("bias must be finite")
        return model
    except (KeyError, TypeError, json.JSONDecodeError, IndexError) as exc:
        raise ModelPackageError("invalid model schema") from exc
    except ValueError as exc:
        raise ModelPackageError(str(exc)) from exc


class EdgeInference:
    """CPU-only int8 linear inference with a hard input-dimension bound."""
    def __init__(self, model: dict, max_abs_input: float = 1_000_000):
        self.model = model
        self.max_abs_input = float(max_abs_input)

    def predict(self, features: Sequence[float]) -> list[float]:
        weights = self.model["weights"]
        if len(features) != len(weights[0]):
            raise ValueError("feature dimension mismatch")
        values = [float(x) for x in features]
        if any(not math.isfinite(x) or abs(x) > self.max_abs_input for x in values):
            raise ValueError("feature value outside finite input bounds")
        return [
            sum(int(w) * x for w, x in zip(row, values)) * float(scale) + float(bias)
            for row, scale, bias in zip(weights, self.model["scales"], self.model["bias"])
        ]


@dataclass
class EnergyBudget:
    """Caller-supplied energy estimates in millijoules; not a hardware meter."""
    limit_mj: float
    used_mj: float = 0.0

    def __post_init__(self):
        if not math.isfinite(self.limit_mj) or self.limit_mj < 0:
            raise ValueError("energy limit must be finite and non-negative")
        if not math.isfinite(self.used_mj) or self.used_mj < 0:
            raise ValueError("energy usage must be finite and non-negative")

    @property
    def remaining_mj(self) -> float:
        return max(0.0, self.limit_mj - self.used_mj)

    def consume(self, estimated_mj: float) -> bool:
        if not math.isfinite(estimated_mj) or estimated_mj < 0:
            raise ValueError("energy estimate must be finite and non-negative")
        if self.used_mj + estimated_mj > self.limit_mj:
            return False
        self.used_mj += estimated_mj
        return True

    def reset(self) -> None:
        self.used_mj = 0.0


def aggregate_updates(updates: Iterable[Sequence[float]], *,
                      min_clients: int = 3, clip_norm: float = 1.0,
                      noise_stddev: float = 0.0, seed: int | None = None) -> list[float]:
    """Equal-weight clipped update aggregation.

    Raw examples never enter this function. This is NOT secure aggregation and
    noise_stddev alone is NOT a formal differential-privacy guarantee: there is
    no privacy accountant or calibrated sampling model in this primitive.
    """
    import random
    vectors = [[float(x) for x in update] for update in updates]
    if min_clients < 2 or len(vectors) < min_clients:
        raise ValueError("insufficient participants")
    width = len(vectors[0]) if vectors else 0
    if width < 1 or width > 65536 or any(len(v) != width for v in vectors):
        raise ValueError("updates must have equal bounded dimensions")
    if not math.isfinite(clip_norm) or clip_norm <= 0:
        raise ValueError("clip_norm must be finite and positive")
    if not math.isfinite(noise_stddev) or noise_stddev < 0:
        raise ValueError("noise_stddev must be finite and non-negative")
    clipped = []
    for vector in vectors:
        if any(not math.isfinite(x) for x in vector):
            raise ValueError("updates must be finite")
        norm = math.sqrt(sum(x * x for x in vector))
        factor = min(1.0, clip_norm / norm) if norm else 1.0
        clipped.append([x * factor for x in vector])
    mean = [sum(v[i] for v in clipped) / len(clipped) for i in range(width)]
    if noise_stddev:
        rng = random.Random(seed)
        mean = [x + rng.gauss(0.0, noise_stddev) for x in mean]
    return mean


def install_signed_model(model_bytes: bytes, manifest: dict, signature: bytes,
                         trusted_public_key: bytes, destination: str | Path,
                         *, current_version: int = 0) -> dict:
    """Verify Ed25519 + digest + monotonic version, then atomically install.

    Manifest signed fields: {version, sha256, format}. Signature is over the
    canonical JSON encoding of exactly those fields. Key rotation is an
    explicit operator action; no key is fetched over the network.
    """
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        required = {"version", "sha256", "format"}
        if set(manifest) != required:
            raise ModelPackageError("manifest fields must be exactly version, sha256, format")
        version = manifest["version"]
        if type(version) is not int or version <= current_version:
            raise ModelPackageError("model version is not newer than installed version")
        if manifest["format"] != "hf-int8-linear-json-v1":
            raise ModelPackageError("unsupported model format")
        if _sha256(model_bytes) != manifest["sha256"]:
            raise ModelPackageError("model digest mismatch")
        # Validate before touching the destination.
        load_model(model_bytes)
        Ed25519PublicKey.from_public_bytes(trusted_public_key).verify(
            signature, _canonical(manifest))
    except ModelPackageError:
        raise
    except ImportError as exc:
        raise ModelPackageError("Ed25519 support requires the 'cryptography' package") from exc
    except Exception as exc:
        raise ModelPackageError("model signature or key verification failed") from exc

    target = Path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".hf-model-", dir=str(target.parent))
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(model_bytes)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, target)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return {"version": version, "sha256": manifest["sha256"],
            "path": str(target), "verified": True}
