"""Offline speech adapters; binaries and models must already exist locally."""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Sequence


class LocalRuntimeError(RuntimeError):
    """Raised when a local speech runtime fails or is unavailable."""


def _require_file(path: Path, label: str) -> Path:
    path = Path(path).expanduser().resolve()
    if not path.is_file():
        raise FileNotFoundError(f"{label} not found locally: {path}")
    return path


class WhisperCppSTT:
    """Speech-to-text via a preinstalled whisper.cpp CLI and local model."""

    def __init__(self, executable: Path, model: Path, *, language: str = "auto",
                 timeout_seconds: int = 180) -> None:
        self.executable = _require_file(executable, "whisper.cpp executable")
        self.model = _require_file(model, "Whisper model")
        self.language = language
        self.timeout_seconds = timeout_seconds

    def transcribe(self, audio: Path) -> str:
        audio = _require_file(audio, "Audio input")
        output_prefix = audio.with_name(audio.stem + ".hf-transcript")
        command: Sequence[str] = (
            str(self.executable), "-m", str(self.model), "-f", str(audio),
            "-otxt", "-of", str(output_prefix),
        )
        if self.language != "auto":
            command += ("-l", self.language)
        try:
            subprocess.run(command, check=True, capture_output=True, text=True,
                           timeout=self.timeout_seconds, shell=False)
            transcript_file = output_prefix.with_suffix(".txt")
            if not transcript_file.is_file():
                raise LocalRuntimeError("whisper.cpp completed without producing its text output")
            return transcript_file.read_text(encoding="utf-8").strip()
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
            raise LocalRuntimeError(f"Local STT failed: {exc}") from exc


class PiperTTS:
    """Text-to-speech via a preinstalled Piper CLI and local ONNX voice."""

    def __init__(self, executable: Path, voice_model: Path, *,
                 timeout_seconds: int = 180) -> None:
        self.executable = _require_file(executable, "Piper executable")
        self.voice_model = _require_file(voice_model, "Piper voice model")
        self.timeout_seconds = timeout_seconds

    def synthesize(self, text: str, output_wav: Path) -> Path:
        if not text or not text.strip():
            raise ValueError("TTS text must not be empty")
        output_wav = Path(output_wav).expanduser().resolve()
        output_wav.parent.mkdir(parents=True, exist_ok=True)
        command = (str(self.executable), "--model", str(self.voice_model),
                   "--output_file", str(output_wav))
        try:
            subprocess.run(command, input=text, check=True, capture_output=True,
                           text=True, timeout=self.timeout_seconds, shell=False)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
            raise LocalRuntimeError(f"Local TTS failed: {exc}") from exc
        if not output_wav.is_file() or output_wav.stat().st_size == 0:
            raise LocalRuntimeError("Piper completed without producing a non-empty WAV")
        return output_wav
