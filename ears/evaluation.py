"""Real-clip evaluation primitives for the EARS prototype.

Pure standard-library harness. It validates local PCM WAV clips, delegates inference
to an injected predictor, and reports measured per-clip latency and classification
metrics. It never downloads clips or sends audio anywhere.
"""
from __future__ import annotations

from collections import Counter
import hashlib
from dataclasses import asdict, dataclass
import json
import math
from pathlib import Path
import statistics
import time
import wave
from typing import Callable, Iterable

LABELS = ("speech", "laughter", "music", "silence", "noise")
CLASSICAL_FIRST = ("beethoven_classical", "classical", "music", "speech", "laughter", "silence", "noise")


@dataclass(frozen=True)
class Clip:
    clip_id: str
    path: str
    label: str
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class WavInfo:
    sample_rate: int
    channels: int
    sample_width: int
    frames: int
    duration_seconds: float


@dataclass(frozen=True)
class ClipResult:
    clip_id: str
    expected: str
    predicted: str
    duration_seconds: float
    inference_ms: float
    correct: bool


@dataclass(frozen=True)
class Evaluation:
    clip_count: int
    correct_count: int
    accuracy: float
    mean_latency_ms: float
    p50_latency_ms: float
    p95_latency_ms: float
    total_audio_seconds: float
    per_class_recall: dict[str, float]
    confusion: dict[str, dict[str, int]]
    results: tuple[ClipResult, ...]

    def to_dict(self) -> dict:
        value = asdict(self)
        value["results"] = [asdict(item) for item in self.results]
        return value


def load_manifest(path: str | Path) -> list[Clip]:
    """Load JSONL rows: {id, path, label, tags?}; stable-sort classical first."""
    rows: list[Clip] = []
    with Path(path).open("r", encoding="utf-8") as stream:
        for line_number, line in enumerate(stream, 1):
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            try:
                row = json.loads(line)
                clip = Clip(
                    clip_id=str(row["id"]),
                    path=str(row["path"]),
                    label=str(row["label"]).lower(),
                    tags=tuple(str(tag).lower() for tag in row.get("tags", ())),
                )
            except (ValueError, TypeError, KeyError) as exc:
                raise ValueError(f"invalid manifest row {line_number}: {exc}") from exc
            if not clip.clip_id or clip.label not in LABELS:
                raise ValueError(f"invalid id or label on manifest row {line_number}")
            rows.append(clip)
    priority = {tag: index for index, tag in enumerate(CLASSICAL_FIRST)}
    rows.sort(key=lambda item: (
        min((priority[tag] for tag in item.tags if tag in priority), default=len(priority)),
        item.clip_id,
    ))
    return rows


def resolve_clip(root: str | Path, relative_path: str) -> Path:
    """Resolve a clip beneath root; reject traversal and symlink escapes."""
    base = Path(root).resolve(strict=True)
    # Resolve non-strictly first so traversal is rejected even when the outside
    # target does not exist; only then require the contained target to exist.
    candidate = (base / relative_path).resolve(strict=False)
    if candidate != base and base not in candidate.parents:
        raise ValueError(f"clip path escapes dataset root: {relative_path}")
    try:
        candidate = candidate.resolve(strict=True)
    except (FileNotFoundError, OSError) as exc:
        raise ValueError(f"clip does not exist or cannot be resolved: {relative_path}") from exc
    if candidate != base and base not in candidate.parents:
        raise ValueError(f"clip path escapes dataset root: {relative_path}")
    if not candidate.is_file():
        raise ValueError(f"clip is not a regular file: {relative_path}")
    return candidate



def validate_real_clip_manifest(path: str | Path, data_root: str | Path) -> list[Clip]:
    """Strict real-recording preflight: rights, consent, SHA-256, format and duration.

    This is separate from the permissive synthetic test path. It refuses pending
    or missing provenance and never fetches data or contacts a rights holder.
    """
    manifest_path = Path(path)
    root = Path(data_root)
    rows: list[dict] = []
    seen_ids: set[str] = set()
    with manifest_path.open("r", encoding="utf-8") as stream:
        for line_number, line in enumerate(stream, 1):
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            try:
                row = json.loads(line)
            except ValueError as exc:
                raise ValueError(f"invalid real-clip manifest row {line_number}: {exc}") from exc
            clip_id = row.get("id")
            if not isinstance(clip_id, str) or not clip_id.strip() or clip_id in seen_ids:
                raise ValueError(f"missing or duplicate clip id on row {line_number}")
            seen_ids.add(clip_id)
            required_text = ("source_id", "recording_license", "source_attribution")
            for field_name in required_text:
                value = row.get(field_name)
                if not isinstance(value, str) or not value.strip() or value.lower().startswith("pending"):
                    raise ValueError(f"{field_name} must be populated on row {line_number}")
            if row.get("recording_rights_status") != "cleared":
                raise ValueError(f"recording rights are not cleared on row {line_number}")
            if row.get("consent_status") not in ("consented", "not_applicable"):
                raise ValueError(f"voice/environment consent is not cleared on row {line_number}")
            if row.get("split") != "evaluation":
                raise ValueError(f"real-clip rows must be held-out evaluation data on row {line_number}")
            expected_hash = row.get("sha256")
            if not isinstance(expected_hash, str) or len(expected_hash) != 64:
                raise ValueError(f"sha256 must be a 64-character hex digest on row {line_number}")
            try:
                bytes.fromhex(expected_hash)
            except ValueError as exc:
                raise ValueError(f"sha256 is not hexadecimal on row {line_number}") from exc
            clip_path = resolve_clip(root, str(row.get("path", "")))
            actual_hash = hashlib.sha256(clip_path.read_bytes()).hexdigest()
            if actual_hash != expected_hash.lower():
                raise ValueError(f"clip SHA-256 mismatch on row {line_number}")
            info = inspect_wav(clip_path)
            target_duration = row.get("target_duration_seconds", 8)
            if not isinstance(target_duration, (int, float)) or isinstance(target_duration, bool) or target_duration <= 0:
                raise ValueError(f"invalid target duration on row {line_number}")
            if abs(info.duration_seconds - float(target_duration)) > 0.05:
                raise ValueError(f"clip duration differs from declared target on row {line_number}")
            rows.append(row)
    if not rows:
        raise ValueError("real-clip manifest is empty")
    return load_manifest(manifest_path)


def inspect_wav(path: str | Path) -> WavInfo:
    """Accept uncompressed PCM WAV only; reject malformed/empty audio."""
    try:
        with wave.open(str(path), "rb") as audio:
            if audio.getcomptype() != "NONE":
                raise ValueError("only uncompressed PCM WAV is supported")
            channels = audio.getnchannels()
            width = audio.getsampwidth()
            rate = audio.getframerate()
            frames = audio.getnframes()
            if channels not in (1, 2) or width not in (1, 2, 3, 4) or rate <= 0 or frames <= 0:
                raise ValueError("unsupported or empty PCM WAV")
            return WavInfo(rate, channels, width, frames, frames / rate)
    except (wave.Error, EOFError) as exc:
        raise ValueError(f"invalid WAV file {path}: {exc}") from exc


def _percentile(values: list[float], percentile: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, math.ceil(percentile * len(ordered)) - 1))
    return ordered[index]


def evaluate_manifest(
    manifest: Iterable[Clip],
    dataset_root: str | Path,
    predictor: Callable[[bytes, WavInfo], str],
) -> Evaluation:
    """Evaluate a local predictor against labelled clips; predictor receives WAV bytes."""
    results: list[ClipResult] = []
    confusion = {expected: {predicted: 0 for predicted in LABELS} for expected in LABELS}
    for clip in manifest:
        if clip.label not in LABELS:
            raise ValueError(f"unsupported expected label: {clip.label}")
        path = resolve_clip(dataset_root, clip.path)
        info = inspect_wav(path)
        payload = path.read_bytes()
        started = time.perf_counter()
        predicted = str(predictor(payload, info)).lower()
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        if predicted not in LABELS:
            raise ValueError(f"predictor returned unsupported label: {predicted}")
        confusion[clip.label][predicted] += 1
        results.append(ClipResult(
            clip.clip_id, clip.label, predicted, info.duration_seconds,
            elapsed_ms, predicted == clip.label,
        ))
    count = len(results)
    latencies = [item.inference_ms for item in results]
    correct = sum(item.correct for item in results)
    recalls = {}
    for label in LABELS:
        support = sum(confusion[label].values())
        recalls[label] = (confusion[label][label] / support) if support else 0.0
    return Evaluation(
        clip_count=count,
        correct_count=correct,
        accuracy=(correct / count) if count else 0.0,
        mean_latency_ms=statistics.fmean(latencies) if latencies else 0.0,
        p50_latency_ms=_percentile(latencies, 0.50),
        p95_latency_ms=_percentile(latencies, 0.95),
        total_audio_seconds=sum(item.duration_seconds for item in results),
        per_class_recall=recalls,
        confusion=confusion,
        results=tuple(results),
    )


class StreamingPCMBuffer:
    """Bounded rolling PCM window; default 2.5 s, permitted range 2–3 s.

    Append only complete PCM frames. A snapshot is a copy and does not expose
    mutable internal storage. The caller owns the audio source and inference.
    """
    def __init__(self, sample_rate: int, channels: int, sample_width: int,
                 window_seconds: float = 2.5):
        if sample_rate <= 0 or channels not in (1, 2) or sample_width not in (1, 2, 3, 4):
            raise ValueError("invalid PCM format")
        if not 2.0 <= window_seconds <= 3.0:
            raise ValueError("window_seconds must be between 2.0 and 3.0")
        self.sample_rate = sample_rate
        self.channels = channels
        self.sample_width = sample_width
        self.frame_width = channels * sample_width
        self.max_frames = int(sample_rate * window_seconds)
        self.max_bytes = self.max_frames * self.frame_width
        self._buffer = bytearray()

    def append(self, pcm: bytes) -> bytes:
        if len(pcm) % self.frame_width:
            raise ValueError("chunk ends in a partial PCM frame")
        self._buffer.extend(pcm)
        if len(self._buffer) > self.max_bytes:
            excess = len(self._buffer) - self.max_bytes
            excess = ((excess + self.frame_width - 1) // self.frame_width) * self.frame_width
            del self._buffer[:excess]
        return self.snapshot()

    def snapshot(self) -> bytes:
        return bytes(self._buffer)

    @property
    def buffered_seconds(self) -> float:
        return len(self._buffer) / self.frame_width / self.sample_rate

    def clear(self) -> None:
        self._buffer.clear()
