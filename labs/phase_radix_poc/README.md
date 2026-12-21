# Phase-radix POC — phase-noise-only benchmark

Attribution: Zachary Dakota Hulse a.k.a. HeavenzFire  
Scope: analytic classical M-PSK phase-noise benchmark; no optical hardware, no quantum receiver model, no physical measurement.

## Reproduction result

**Restricted-model target: PASS.** At Gaussian phase jitter sigma = 0.15 radians, the analytic nearest-sector model gives:

| Modulation | Symbol error | Gray bit error | Gross success score* | M-ary mutual information (bits/symbol) |
|---|---:|---:|---:|---:|
| Binary (2-PSK) | ~1.16e-25 | ~0 | 1.000000 | 1.000000 |
| 4-PSK | 1.64e-7 | 8.21e-8 | 2.000000 | 1.999996 |
| 8-PSK | 0.00884484 | 0.00294828 | **2.973465** | **2.918121** |
| 16-PSK | 0.19053539 | 0.04765535 | 3.237858 | 3.105795 |
| 32-PSK | 0.51279071 | 0.11247587 | 2.436046 | 3.245119 |

*The arithmetic uses log2(M) bits per symbol, one launched photon-equivalent per data symbol, and counts all bits in a symbol only when the symbol is decoded correctly. This is a deliberately narrow phase-jitter-only metric, not Shannon mutual information and not a physical bits/photon measurement. The binary result rounds to 1.0.

The requested 2.97 vs 1.0 *gross success-score* target is reproduced under these stated assumptions. The proper M-ary mutual information is 2.918121 vs 1.000000 bits/symbol in this same phase-noise-only model. Neither is evidence that an optical link can physically deliver that many information bits per photon.

## Error model and reproducibility

- M-PSK constellation: M equally spaced phases; M in {2, 4, 8, 16, 32}.
- Transmitted phase is zero by rotational symmetry.
- Phase error is unwrapped Gaussian N(0, sigma^2), in radians.
- Receiver selects nearest phase sector; exact sector probabilities are integrated with the Gaussian CDF (error function), not Monte Carlo.
- Gray labeling is used for bit-error accounting.
- Gross success score = log2(M) * (1 - symbol_error); it credits all payload bits only when the decoded symbol is correct and is not mutual information.
- M-ary mutual information = log2(M) - H(transition probabilities), calculated from the complete nearest-sector transition distribution for the symmetric discrete memoryless channel.
- For the table above, launched data-photon equivalents/symbol = 1, detection efficiency = 1, and reference/source/detector overhead = 0.
- The ideal symbol-code rate is mutual_information_bits_per_symbol / log2(M), the asymptotic channel-coding limit for this phase-noise-only M-ary channel. It is not an implemented code; finite-block coding, residual error, decoder energy, and latency remain unmeasured.
- Optional loss accounting multiplies by detector efficiency eta. Optional per-symbol overhead divides by (1 + overhead photon-equivalents). Run: `python phase_radix.py --efficiency 0.8 --overhead 0.25`.
- Sweep: `python phase_radix.py`. Tests: `python -m unittest -v`.

## Lane findings

### 1. Noise and radix sweep

**Hypothesis:** at fixed phase jitter, increasing radix initially raises payload, then decision-sector narrowing causes a crossover.  
The script sweeps sigma = 0.02, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50 radians and radix 2/4/8/16/32 (45 points). Best gross-score radix by sigma is 32, 32, 16, 16, 8, 8, 8, 8, 4 respectively. The best M-ary mutual-information radix in the tested set is 32 at every sigma. At sigma 0.15, gross score falls from radix 16 to 32, while mutual information rises from 3.1058 to 3.2451 bits/symbol, because the decoder can extract information from which wrong sector was selected. Extended calculation approaches a plateau near 3.341 bits/symbol by radix 256–512 at sigma 0.15; the information-rate crossover is diminishing returns beyond the requested range, not a drop by radix 32. This distinction shows why the gross score is not a reliable information-rate metric.

**Kill criterion:** reject a radix advantage if it disappears under mutual information, equal post-FEC error, equal optical mode/photon budget, or measured end-to-end energy.  
**Next test:** run the full sigma/radix sweep with mutual information, paired uncertainty, and a fixed total-photon/mode ledger.

### 2. Error correction

**Hypothesis:** 8-PSK retains a net gain after realistic FEC only if its raw BER remains below the chosen code's operating threshold and the rate/decoder penalties stay small.  
At sigma 0.15, 8-PSK raw Gray BER is 0.0029483 and the full M-ary mutual information is 2.91812 bits/symbol. The asymptotic ideal symbol-code rate is 0.972707 (2.73% coding redundancy at the Shannon limit), before optical loss and reference overhead. At sigma 0.20, it falls to 2.66576 bits/symbol and rate 0.888588. These are channel limits, not practical FEC results: finite block length, residual error, decoder energy, latency, and implementation gap are not measured. At sigma 0.15, radix 16 yields 3.10579 and radix 32 yields 3.24512 bits/symbol by mutual information, despite the gross-score reversal.

**Kill criterion:** if an implemented code's rate, residual error, decoder energy, and latency erase the binary-relative gain, the FEC-adjusted advantage fails.  
**Next test:** implement a finite-block code and measure post-FEC BER, code rate, decoder energy, and latency against binary under the same target error.

### 3. Energy / photon

**Hypothesis:** 8-PSK can reduce energy per delivered bit only if payload gain survives matched error and complete photon/electrical overhead accounting.  
Accounting identity in this POC:
`net = eta * I_MPSK / (1 + O)`
where eta is total probability of detecting a launched data photon, I_MPSK is M-ary mutual information (or a measured practical code rate below it), and O is reference/source/detector overhead measured in photon-equivalents per data symbol. Energy per delivered information bit is proportional to `(1+O)/(eta*I_MPSK)` at a fixed wavelength.

At equal eta and equal O, these common multipliers do not change the radix ratio. For example, eta=0.80 and O=0.25 reduce the 8-PSK ideal phase-only information rate from 2.91812 to 1.86760 bits per total launched photon (binary: 0.64000). If the high-radix system needs more reference photons, calibration pulses, detector power, or lower-efficiency hardware, its apparent gain shrinks. No physical equal-error-rate optical comparison is established: this phase-noise-only model has no photon shot noise or receiver discrimination model.

**Equal-error illustration:** in this phase-only model, 1% symbol error requires sigma = pi/(M*2.5758): 0.60982 rad for binary and 0.15246 rad for 8-PSK. With one photon-equivalent per symbol and identical eta/overhead, M-ary mutual information is 0.91921 vs 2.90921 bits/symbol. This is not a physical equal-energy result because shot noise and receiver discrimination are omitted.  
**Kill criterion:** compare binary and 8-PSK at matched end-to-end information error, same launched and detected photon budgets, same optical bandwidth/time modes, and measured electrical/optical overhead. Fail if joules per delivered information bit are not lower.  
**Next test:** perform that matched-error optical experiment while independently calibrating photons/mode and charging pilot, detector, and decoder overhead.

### 4. Geometry / frequency

**Hypothesis:** geometry/frequency channels improve aggregate throughput only when orthogonality survives without disproportionate synchronization and reference overhead.  
Phase separation is 2pi/M and the decision half-margin is pi/M. Timing-jitter equivalent is `sigma_t = sigma_phi/(2*pi*f)`; path-length equivalent is `delta_L = lambda*sigma_phi/(2*pi)`. For sigma=0.15 rad, 10 GHz gives 2.39 ps RMS timing jitter; at 1550 nm the equivalent path fluctuation is 37.0 nm. These are conversions, not tolerance measurements.

Geometry/frequency multiplexing creates additional channels only if modes remain orthogonal and crosstalk, guard bands, phase-reference, filtering, and detector costs are accounted for. Independent channels multiply aggregate throughput, not bits/photon per channel; no multiplicative radix compounding follows automatically.

**Kill criterion:** if cross-channel leakage or synchronization overhead grows enough to reduce net information per launched photon, geometry/frequency adds capacity but not radix efficiency.  
**Next test:** measure a two-channel pilot/data setup, then increase channels while tracking crosstalk, guard-band loss, reference photons, and net bits per total photon.

### 5. Hardware POC design (design only; no purchase/spend)

**Hypothesis:** a calibrated phase-modulated bench can reproduce the phase-noise curve, but only full photon and reference accounting can test a physical efficiency advantage.  
- Source: attenuated narrow-linewidth laser with calibrated mean photon number per temporal mode; include a calibrated power meter and independent photon-number calibration.
- Modulator: phase modulator driven by a low-jitter pattern generator; generate binary, QPSK, 8-PSK, 16-PSK and 32-PSK with identical symbol rate and pulse shape.
- Phase reference: pilot/reference tone or time-multiplexed pilot; measure and charge its photons, optical power, and time slots to the overhead ledger.
- Channel/control: variable optical attenuator, polarization control, temperature logging, fiber spool or calibrated phase-noise injection; randomized symbol order and blinded radix labels.
- Detector: calibrated single-photon detector or coherent receiver selected before preregistration; record efficiency, dark counts, dead time, afterpulsing, saturation, and timing jitter.
- Calibration: independently measure launched photons/mode, detected counts, insertion loss, detector efficiency, phase-noise PSD/RMS, frequency drift, and reference overhead.
- Protocol: preregister at least 10^6 symbols per radix per condition; sweep calibrated sigma including 0.15 rad; include randomized phase and shuffled controls; use the same mean photon number per mode and bandwidth; publish raw counts and uncertainty; run independent decode and analysis.
- Pass bars: (i) measured 8-PSK net information bits per *total launched photon* exceed binary with 95% CI excluding zero; (ii) matched post-FEC error rate; (iii) reference photons, detector loss, and all overhead charged; (iv) result repeats on a second calibration day and independent analysis. The specific 2.97 target passes only if measured net value is within 1% of 2.97 under a fully specified photon/mode definition. Otherwise report the measured value, including nulls.  
**Kill criterion:** no reproducible positive lower confidence bound, unmatched error rate, or incomplete photon ledger.  
**Next test:** freeze the calibration and analysis protocol, then execute the bench matrix only after hardware is independently available and approved; this repository change authorizes no purchase.

### 6. Strongest classical counterexplanation / attempt to kill

**Hypothesis under attack:** high-radix phase encoding delivers more information per total photon than coherent binary/QPSK under a fair bandwidth, mode, and receiver comparison.  
This is ordinary M-PSK under phase jitter. Three label bits per 8-PSK symbol are not three reliably decoded information bits. The present gross metric awards all three only when the symbol is right; it is not mutual information. A coherent receiver's shot noise, phase-reference estimation, and finite photons alter the error distribution. Detector efficiency and loss reduce detected photons. FEC consumes rate and adds decoder cost.

The bosonic pure-loss channel Holevo capacity for mean photon number N per temporal mode is `g(N)=(1+N)log2(1+N)-Nlog2(N)` bits/mode. At N=1, `g(1)=2` bits/mode. Thus 2.97 bits per photon cannot be a physically delivered information rate if the claim means one mean photon per temporal mode and one mode per symbol: it exceeds this channel upper bound before implementation losses. A different sparse-mode definition (N<1, many vacuum modes) changes the bound per photon, but then time/bandwidth/mode accounting must be included. Coherent binary/QPSK and conventional 8-PSK are the correct baselines, not an unspecified binary idealization.

**Kill criterion:** any physical bits/photon claim exceeding the relevant Holevo bound, or any claimed gain that disappears against a matched coherent receiver with complete mode and photon accounting, is rejected.  
**Next test:** preregister the optical mode definition and mean photons/mode, then compare coherent BPSK/QPSK and 8-PSK using mutual information and total launched-photon counts.  
**What survives:** only the narrow mathematical statement that under a Gaussian phase-jitter-only nearest-sector model at sigma=0.15, the gross symbol-success score for 8-PSK is 2.9735 vs 1.0 for binary. No novel coding, quantum, physical photon-efficiency, or compounded advantage is established.

## Synthesis: does it compound?

No demonstrated compounding. The clean factorization is:
`net information bits / total launched photon = I_MPSK * R_practical * eta / (1 + O_reference+source+detector)`.
I_MPSK is phase-noise channel mutual information per symbol; R_practical is the achieved code rate as a fraction of the ideal channel-coding limit; eta is total detection efficiency; O is overhead photon-equivalents per data symbol. Geometry/frequency channel count can multiply aggregate throughput when channels are independent, but does not multiply per-photon efficiency. The 2.97 ratio is a gross per-symbol success score; phase-only mutual information is 2.918. FEC implementation gap, optical loss, detector efficiency, reference photons, bandwidth/mode constraints, and electrical energy are separate multipliers/penalties.

## Status

- Analytic phase-jitter gross-score target: PASS (restricted assumptions only); M-ary mutual information at the same point is 2.918121 bits/symbol.
- POC unit tests: 5/5 passed in a local standard-library test run using the branch source mirrored into a temporary runtime; no GitHub Actions run is claimed. Tests do not validate hardware.
- Physical 2.97 information bits/photon: NOT ESTABLISHED; under N=1 photon/mode, contradicted by the 2-bit/mode Holevo upper bound.
- Hardware measurements, equal-error-rate comparison, implemented FEC, measured joules/bit, and multiplexing compounding: NOT RUN / UNKNOWN.
- No hardware was operated, no equipment purchased, no spend, no contact, no public post, no external worker/service/account used.
