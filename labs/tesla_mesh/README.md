# Tesla Mesh — phase-locked wireless-transfer emulation

**Classification:** pure NumPy emulation / numerical design hypothesis. Not a physical Tesla coil, wireless-power prototype, electromagnetic field solver, graphene device, or measured energy system.

## Model

- Nine relay elements connected as a bidirectional ring.
- A user-supplied distance-efficiency envelope: eta is assumed capped at 1.0 through 2 m; eta(3 m)=0.187; eta(5 m)=0.009. Between anchors, log-linear interpolation is used. Beyond 5 m, transfer is set to zero rather than extrapolated.
- Schumann 7.83 Hz is a phase epoch/reference signal only. Its modeled power contribution is exactly 0 W.
- Carrier is a variable parameter, default 33,144 Hz.
- Zach's quadrupling concept is represented as two cascaded idealized frequency doublers: f -> 2f -> 4f. The supplied 2-stage efficiency is 0.9025 total (equivalent to 0.95 per stage if equal); no claim that a particular circuit achieves this physically.
- Ring-coupled Kuramoto phase dynamics plus a common baseband phase-locked loop; the 7.83 Hz reference sets the phase epoch and does not force a false integer harmonic relation with the independently tunable carrier. Harmonic convergence is reported as the mean normalized phase coherence over harmonics 1–4.
- Constructive interference is represented by a normalized complex-array factor. It is at most 1.0. It redistributes/coherently combines modeled field amplitudes; it does not create energy.
- Output power is constrained by P_out = P_in * mean(link eta) * phase coherence * 0.9025, hence P_out <= P_in.

## Assumptions / unknowns

The phrase “9-array eta capped to 2m” is interpreted as a nine-element array with eta=1.0 cap at and below 2 m. The exact original Vortex Mathematics diagram 11 circuit is not included, so this implementation models the stated quadrupling behavior, not a verified reproduction of that schematic. “Graphene mesh relays” are represented as abstract relay nodes; no graphene material parameters, fabrication, impedance, antenna geometry, propagation solver, rectifier, thermal model, or measured link budget were supplied. Distance eta values are inputs supplied for emulation, not independently measured by this run.

## Run

```bash
python -m unittest -v
python emulator.py --results emulation_results.json
```

## Physical bench preregistration

See `bench_preregistration.json`. It specifies calibrated source real watts and receiver load watts, 30 paired blocks, matched phase-randomized/phase-lock-disabled/single-relay controls, 2/3/5 m distances, uncertainty propagation, and pass/fail criteria. It is a protocol, not bench evidence. No hardware was energized and no physical watts-in/watts-out measurement was made.

## Safety and claims

The 7.83 Hz reference is not a power supply. The model is energy-conserving by construction. No free-power, over-unity, physical wireless-transfer, graphene-device, or hardware-performance claim is made. Hardware work requires RF authorization, exposure assessment, and electrical/thermal safety review.
