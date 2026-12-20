# Quantum output recreation — 2026-12-19

## Numbers first
- Tunneling arithmetic fixtures: 4 defined; dimensionless normalized-unit arithmetic, not measurements.
- Heavy-pixel model: 16 x 16 = 256 synthetic pixels by default.
- UHA-01: 64 samples by default over 1 second at 64 Hz; illustrative parameters, not recovered canonical constants. Acronym expansion unknown.
- Gyroid scan: 16^3 = 4,096 voxels per iso-level; illustrative levels -0.5, 0, +0.5.
- Tuesday Questions canon: 0 question entries recovered; provenance index records known/unknown sources.
- Empirical observations: 0. Physical realizability: unproven.

## Tunneling arithmetic
Uses rectangular-barrier WKB for E < V:
T = exp(-2 kappa a), kappa = sqrt(2 m (V-E)) / hbar.
Four fixtures use normalized units m=0.5 and hbar=1, with kappa*a values 0.5, 0.5, 1, 0.5. This verifies arithmetic and implementation only, not calibrated physical inputs or experimental transmission.

## Heavy pixels
Parameters: width=16, height=16, base_intensity=0.5, spatial_frequency_x=3, spatial_frequency_y=5, phase_offset=0, phase_weight=0.25, quantization_levels=256. Each synthetic pixel has coordinates, intensity, quantized value, phase and weight. Not recovered image data or detector output.

## UHA-01 harmonic
Parameters: amplitude=1, fundamental_hz=1, second_harmonic_ratio=0.25, phase=0, sample_rate=64 Hz, duration=1 s, offset=0. Output sums a sinusoidal fundamental and second harmonic. UHA-01 is retained as the user's label; acronym expansion and canonical historical parameters were not recovered. Defaults are illustrative.

## Gyroid topologies
Classical periodic implicit field on normalized [0,1]^3:
g(x,y,z)=sin(2 pi x)cos(2 pi y)+sin(2 pi y)cos(2 pi z)+sin(2 pi z)cos(2 pi x).
Scanner reports positive, negative and near-surface voxel counts at iso-levels -0.5, 0, +0.5. It does not calculate homology, prove connectedness, infer physical material, or establish a quantum field.

## Tuesday Questions canon
See tuesday_questions_canon.json. Repository search and prior-conversation retrieval did not recover original questions. Index is intentionally empty rather than filled with invented canon. Complete it only with verbatim question text and traceable source/date/author.

## Reproduce
From this directory:
python -m unittest -v test_models.py
Four tunneling tests alone:
python -m unittest -v test_models.TunnelingArithmeticTests
All models are deterministic classical computations. No quantum hardware, quantum advantage, physical validation, deployment, network access, telemetry or external data collection is used.
