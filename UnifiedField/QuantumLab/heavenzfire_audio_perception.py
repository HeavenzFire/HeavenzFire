#!/usr/bin/env python
"""HeavenzFire audio perception: waveform-grounded analysis for owned/authorized recordings.

This module measures audio properties; it does not claim to identify a singer,
judge emotion, or separate vocals from accompaniment without dedicated models.
"""
from __future__ import annotations
import argparse, json, math
from pathlib import Path
from datetime import datetime, timezone
import numpy as np
import soundfile as sf
from scipy import signal

IDENTITIES = {
    "heavenzfire": ["HeavenzFire", "HeavenzFire369", "@heavenzfire1"],
    "zachary_dakota_hulse": ["Zachary Dakota Hulse", "Zachary Hulse"],
}

def analyze(path: str, identity: str, kind: str = "unspecified") -> dict:
    p = Path(path).expanduser().resolve()
    audio, sr = sf.read(str(p), always_2d=True, dtype="float32")
    if audio.size == 0 or sr <= 0:
        raise ValueError("Audio file is empty or has an invalid sample rate")
    if not np.isfinite(audio).all():
        raise ValueError("Audio contains NaN or infinite samples")
    frames, channels = audio.shape
    duration = frames / sr
    mono = np.mean(audio, axis=1)
    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64))))
    frame_len = max(1, int(sr * 0.05))
    usable = mono[:(len(mono)//frame_len)*frame_len]
    frame_rms = np.sqrt(np.mean(usable.reshape(-1, frame_len)**2, axis=1)) if len(usable) else np.array([rms])
    silence_ratio = float(np.mean(frame_rms < 10**(-55/20)))
    # Spectral features are computed on a bounded, deterministic sample window.
    segment = mono[:min(len(mono), sr * 60)]
    freqs, psd = signal.welch(segment, fs=sr, nperseg=min(4096, len(segment)))
    total = float(np.sum(psd))
    centroid = float(np.sum(freqs * psd) / total) if total > 0 else 0.0
    cumulative = np.cumsum(psd)
    rolloff = float(freqs[min(np.searchsorted(cumulative, 0.85*cumulative[-1]), len(freqs)-1)]) if total > 0 else 0.0
    zcr = float(np.mean(np.abs(np.diff(np.signbit(segment))))) if len(segment) > 1 else 0.0
    # Pitch candidates are explicitly labelled as mixture-level estimates, not vocal F0.
    peaks, props = signal.find_peaks(psd, distance=max(1, int(40 / max(freqs[1]-freqs[0], 1e-9)))) if len(freqs)>1 else ([], {})
    ranked = sorted((float(psd[i]), float(freqs[i])) for i in peaks if freqs[i] >= 60)
    dominant = [hz for _, hz in ranked[-5:][::-1]]
    result = {
        "schema": "heavenzfire.audio-analysis.v1",
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
        "source": {"path": str(p), "filename": p.name, "bytes": p.stat().st_size,
                   "format": sf.info(str(p)).format, "subtype": sf.info(str(p)).subtype},
        "artist_identity": identity,
        "identity_aliases": IDENTITIES.get(identity, []),
        "recording_kind": kind,
        "signal": {
            "sample_rate_hz": int(sr), "channels": int(channels), "duration_seconds": round(duration, 4),
            "peak_amplitude": round(peak, 7), "rms_amplitude": round(rms, 7),
            "rms_dbfs": round(20*math.log10(max(rms, 1e-12)), 2),
            "clipped_sample_ratio": round(float(np.mean(np.abs(audio) >= 0.999)), 8),
            "near_silence_frame_ratio_below_minus55_dbfs": round(silence_ratio, 5),
            "spectral_centroid_hz": round(centroid, 2), "spectral_rolloff_85_hz": round(rolloff, 2),
            "zero_crossing_rate": round(zcr, 6),
            "dominant_mixture_frequency_candidates_hz": [round(x, 2) for x in dominant],
        },
        "analysis_limits": [
            "Mixture-level spectral estimates are not isolated vocal measurements.",
            "No singer identity, emotion, lyric, or ownership determination is inferred.",
            "Cover/original classification is supplied metadata, not automatically verified."
        ]
    }
    return result

def main():
    ap = argparse.ArgumentParser(description="Analyze an authorized audio recording from its waveform.")
    ap.add_argument("audio")
    ap.add_argument("--identity", choices=sorted(IDENTITIES), required=True)
    ap.add_argument("--kind", choices=["cover", "original", "collaboration", "unspecified"], default="unspecified")
    ap.add_argument("--out")
    args = ap.parse_args()
    data = analyze(args.audio, args.identity, args.kind)
    rendered = json.dumps(data, indent=2, ensure_ascii=False)
    if args.out:
        Path(args.out).write_text(rendered + "\n", encoding="utf-8")
    print(rendered)

if __name__ == "__main__":
    main()
