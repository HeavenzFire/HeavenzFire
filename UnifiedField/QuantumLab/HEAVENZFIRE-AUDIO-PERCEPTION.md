# HeavenzFire Audio Perception

Waveform-grounded first-stage audio analysis for authorized recordings under the
artist identities **HeavenzFire** and **Zachary Dakota Hulse**.

## Run
```powershell
python .\heavenzfire_audio_perception.py "D:\Music\track.wav" --identity heavenzfire --kind original --out ".\reports\track.audio.json"
```
Use `--identity zachary_dakota_hulse` for recordings released under that name.
Use `--kind cover` for covers. The tool reads audio samples directly with
SoundFile and computes signal-level measurements; it does not rely on lyrics,
captions, or metadata as a substitute for listening.

## Current measured features
Duration, sample rate, channel count, peak/RMS level, clipping ratio, silence
ratio, spectral centroid, spectral rolloff, zero-crossing rate, and dominant
mixture-frequency candidates.

## Deliberate limits
These are mixture-level measurements. They are not yet vocal isolation,
transcription, singer verification, emotion recognition, or mastering analysis.
Do not interpret a dominant frequency candidate as the singer's pitch. The next
increment should add source separation, vocal F0/voicing, ASR, alignment, and
per-track human review, each with explicit confidence and provenance.

Only analyze recordings you own or are authorized to process. Preserve original
files; analysis outputs are derived metadata, not replacements.
