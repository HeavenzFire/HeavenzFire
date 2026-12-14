"""Offline voice adapter contract; no hosted speech APIs."""
from pathlib import Path
import subprocess

class LocalVoiceCommand:
    def __init__(self, executable, args=()): self.executable, self.args = str(executable), list(args)
    def run(self, input_path, output_path):
        exe = Path(self.executable)
        if not exe.is_file(): raise FileNotFoundError(f"Local voice executable not found: {exe}")
        result = subprocess.run([str(exe), *self.args, str(input_path), str(output_path)], capture_output=True, text=True, check=False)
        if result.returncode: raise RuntimeError(f"Local voice command failed ({result.returncode}): {result.stderr[-1000:]}")
        return Path(output_path)

# Integrations to configure separately: whisper.cpp or Vosk (ASR), Piper (TTS).
# This contract is not itself a speech recognition or synthesis engine.
