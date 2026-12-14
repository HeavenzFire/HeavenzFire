"""Deterministic audio-energy to simple avatar mouth-shape mapping."""
from __future__ import annotations

import numpy as np


def rms_visemes(pcm: np.ndarray, *, sample_rate: int = 16000,
                 frame_ms: int = 40, silence_threshold: float = 0.012) -> list[dict[str, float]]:
    """Return timestamped mouth openness envelopes from mono float/PCM samples.

    Input is normalized float audio in [-1, 1]. The output is a simple
    jaw-open coefficient, not phoneme-level lip synchronization.
    """
    if sample_rate <= 0 or frame_ms <= 0:
        raise ValueError("sample_rate and frame_ms must be positive")
    audio = np.asarray(pcm, dtype=np.float32)
    if audio.ndim != 1:
        raise ValueError("pcm must be a one-dimensional mono array")
    if not np.all(np.isfinite(audio)):
        raise ValueError("pcm contains NaN or infinity")
    frame_samples = max(1, round(sample_rate * frame_ms / 1000))
    result: list[dict[str, float]] = []
    for start in range(0, len(audio), frame_samples):
        frame = audio[start:start + frame_samples]
        rms = float(np.sqrt(np.mean(np.square(frame)))) if frame.size else 0.0
        openness = 0.0 if rms < silence_threshold else min(1.0, (rms - silence_threshold) / 0.22)
        result.append({"time_ms": start * 1000.0 / sample_rate,
                       "jaw_open": round(openness, 4)})
    return result
