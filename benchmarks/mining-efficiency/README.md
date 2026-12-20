# HeavenzFire Mining Efficiency Lab

**Status: analysis-only. Mining remains DISABLED.** This package defines a measurement protocol and offline calculations. It does not launch a miner, configure a pool, connect to a wallet, change firmware, or authorize mining.

## Evidence labels

Use the ternary evidence state on every conclusion:

- `+1 VERIFIED`: supported by reproducible measurements and independently cross-checked evidence.
- `0 UNKNOWN / ABSTAIN`: missing, noisy, estimated, stale, or not independently reproduced.
- `-1 DISPROVEN / BLOCKED`: contradicted by evidence, economically negative, unsafe, or prohibited by the current authorization boundary.

A value supplied in conversation is a **reported input**, not a verified measurement.

## Critical correction: two different efficiency denominators

Do not conflate whole-system efficiency with marginal profitability.

1. **System efficiency (H/s per wall W)** = sustained local hashrate / average whole-laptop wall watts. This is the comparable hardware-efficiency figure.
2. **Marginal efficiency (H/s per incremental wall W)** = sustained local hashrate / (mining-load wall watts - matched idle wall watts). This is useful for the incremental operating-cost calculation.

The reported **143.9 H/s/W** threshold is **UNKNOWN** until its source records which denominator, algorithm, device boundary, power state, and measurement interval produced it. Do not compare it to either metric until those are matched. Never silently switch denominators.

## Measurement stages

### Stage 0 — idle baseline (no mining)

- Mining process absent; no pool or wallet configured.
- Use a calibrated or independently checked plug-in wall meter at the laptop's AC input.
- Hold display brightness, Windows power mode, peripherals, network state, and background workload constant.
- Record battery state-of-charge and whether the battery is charging; charging transients can contaminate wall-power comparisons.
- After the system settles, record wall watts and CPU/GPU temperatures at a fixed interval for at least 30 minutes.
- Record ambient temperature, meter make/model, meter resolution, and timestamp.
- Repeat the idle baseline before and after any later offline benchmark session.

### Stage 1 — offline benchmark only (requires separate explicit authorization)

This protocol is specified for a future, separately authorized offline benchmark. It is not permission to run one now.

- Use the same algorithm, miner build, OS power mode, memory configuration, and measurement boundary for every comparison.
- No pool URL, wallet, stratum connection, payout endpoint, or other outbound mining connection.
- XMRig documents an embedded `--bench` mode that runs without an Internet connection and prints a checksum that can reveal computation errors. Use only this offline benchmark mode if a separately authorized benchmark is later approved; do not use its online submission option or its Internet-dependent stress mode. Reference: https://github.com/xmrig/xmrig/blob/master/doc/BENCHMARK.md.
- Because the embedded benchmark is a finite hash-count run rather than a continuous 60-minute telemetry stream, allow a 15-minute thermal warm-up, then run consecutive offline benchmark rounds until the observation window reaches at least 60 minutes. Preserve each round's output and elapsed time; do not invent per-second samples the tool did not emit.
- Repeat each configuration at least three times. Alternate baseline and candidate runs (A/B/A/B where practical) to reduce drift.
- Record each completed benchmark round's reported hashrate and elapsed time. Separately sample wall watts, CPU/GPU temperature, clocks, fan behavior, and throttling at a fixed interval (recommended 5 seconds) using local-only instrumentation. Do not claim per-second hashrate samples unless the benchmark actually emits them.
- Report per-round hashrate statistics and telemetry statistics separately: mean, median, minimum, maximum, standard deviation, and sample count. Preserve raw samples.
- A short run is screening evidence, not a sustained-performance or profitability claim.

### Stage 2 — pool-side validation (not authorized)

Pool validation requires a separate explicit authorization and is outside this lab's current scope. If ever authorized, keep local miner hashrate, pool-estimated hashrate, accepted shares, rejected shares, and stale shares as separate fields. Pool hashrate is a statistical estimate whose window and share difficulty matter; do not relabel it as the miner's measured hashrate. Record pool fee schedule, payout threshold, payout fees, latency, and the exact observation window. Never infer a payout from connection status or a local hashrate display.

## Power and efficiency definitions

Let:

- `H` = sustained local hashrate in hashes/second for the named algorithm.
- `W_on` = average whole-laptop wall watts during the measured workload.
- `W_idle` = matched whole-laptop idle wall watts.
- `W_delta = W_on - W_idle` = incremental wall watts.

Then:

- Whole-system efficiency: `E_system = H / W_on` (H/s/W).
- Marginal efficiency: `E_marginal = H / W_delta` (H/s/W), defined only when `W_delta > 0`.
- Incremental daily energy: `kWh/day = W_delta * 24 / 1000`.
- Incremental daily electricity cost: `C_e = W_delta * 24 / 1000 * tariff_usd_per_kwh`.

Use the whole-system figure for a clearly labeled hardware comparison. Use incremental watts for the mining-versus-idle economic decision. If the 143.9 reference was derived using a different boundary, it is not an apples-to-apples gate.

## Net economics and break-even

Let:

- `R_g` = gross daily revenue in USD before pool fees, based on the same algorithm and a timestamped network/reward/price snapshot.
- `f` = pool fee fraction, from 0 through less than 1.
- `P` = marginal electricity tariff in USD/kWh.
- `C_o` = other daily operating costs in USD (payout fees allocated per day, incremental cooling cost, and a separately justified hardware-wear reserve).

Then:

`net_usd_per_day = R_g * (1 - f) - W_delta * 24 / 1000 * P - C_o`

Do not subtract a pool fee twice if the revenue input is already net of that fee. Do not count the whole laptop's baseline idle draw as an incremental cost if it would be powered on anyway; do report both whole-system and marginal figures so the boundary remains visible.

For a revenue rate `r` in USD per (H/s) per day, sustained hashrate `H`, and other daily costs `C_o`, the marginal break-even efficiency is:

`E_be = 0.024 * P / (r * (1 - f) - C_o / H)`

This threshold exists only when the denominator is strictly positive. If `C_o = 0`, it reduces to `0.024 * P / (r * (1 - f))`. The factor 0.024 is 24 hours / 1000 watts-per-kilowatt. This equation assumes revenue scales linearly with hashrate over the modeled interval; actual pool payouts and network conditions vary.

The earlier shorthand `0.024 * P / (r * (1-f))` is therefore valid only when `r` is gross revenue per H/s per day, fees are not already deducted, and other daily costs are zero. Do not use it with gross daily revenue for the entire rig.

## Sensitivity and uncertainty

Store source and timestamp for every external input. Recompute with a transparent scenario grid:

- Coin price: -20%, baseline, +20%.
- Network difficulty: +20%, baseline, -20%.
- Electricity tariff: +20%, baseline, -20%.
- Pool fee: actual schedule, actual +1 percentage point, actual +2 percentage points.
- Incremental wall watts: measured value plus/minus meter uncertainty.
- Hashrate: measured mean with observed run-to-run variation.

These are stress-test assumptions, not forecasts. Difficulty and price should be varied independently and jointly. Include a downside case with lower revenue and higher energy cost. Do not label an estimate as income or a guaranteed payout.

## Lever ranking — testability first, not promised gains

| Rank | Lever | How to isolate it | Reversibility / risk |
|---:|---|---|---|
| 1 | Background workload and display state | Matched idle/load baseline; keep workload constant | Low; do not disable security controls |
| 2 | Cooling path and ambient conditions | Same room, surface, vents, fan mode; log temperatures | Low; no disassembly required |
| 3 | Worker/thread count | One setting per run; compare H/s, watts, and variance | Reversible; moderate thermal load |
| 4 | Memory mode / huge-page availability | Record actual memory channels, speed, and OS status; change one factor | Configuration-dependent |
| 5 | Vendor power profile / documented power cap | Record exact profile and measured wall watts | Reversible where vendor-supported |
| 6 | Undervolting | Only if vendor-supported and separately approved; validate stability | Medium; instability/data-loss risk |
| 7 | Clock tuning | One clock domain at a time; monitor throttling and errors | Medium; thermal/electrical risk |
| 8 | BIOS/firmware modification | Excluded from this initial lab | High; not justified by current evidence |

No setting is presumed to improve efficiency. Keep the baseline; reject any candidate that increases errors, instability, temperature beyond manufacturer limits, or net cost.

## Benchmark matrix

Use the CSV template in this directory. Suggested future comparison rows:

- B0: idle baseline only.
- B1: unchanged vendor defaults, offline benchmark only.
- B2: background workload controlled.
- B3: thread-count sweep.
- B4: cooling/ambient controlled.
- B5: memory configuration documented and compared.
- B6: documented vendor power profile.
- B7: undervolt, only if separately authorized and vendor-supported.
- B8: clock adjustment, only if separately authorized and vendor-supported.

Do not combine levers in one run. Firmware flashing is not a benchmark row.

## Go / no-go gate

**Current state: NO-GO / ABSTAIN. Mining stays disabled.**

A future candidate can be marked `+1 eligible for review` only if all of the following are independently evidenced:

1. The algorithm and device boundary match the comparison baseline.
2. At least three repeat runs have complete raw samples and stable thermals.
3. Whole-system and marginal H/s/W are both reported, with meter uncertainty.
4. Revenue inputs, difficulty, price, pool fee, payout costs, and tariff are timestamped and reproducible.
5. Net daily result remains positive after all costs and a conservative uncertainty/downside margin.
6. No unacceptable instability, throttling, hardware errors, or safety-limit violations occur.

A positive spreadsheet result is not authorization. Eligibility is not permission to enable mining. A separate explicit instruction is required before any mining process, pool connection, wallet use, or configuration change.

## Data integrity and privacy

- Keep raw benchmark samples local; do not upload telemetry or wallet identifiers.
- No telemetry, remote monitoring, cloud dashboards, or automatic pool lookups in this lab.
- External price/difficulty data, if later used, must be manually imported with source and timestamp and treated as estimates.
- Never store seed phrases, private keys, credentials, or full wallet addresses in benchmark records.
- Preserve negative results and failed runs; do not delete inconvenient measurements.
- Every report states repository, branch, commit SHA, test command/results, and evidence state.

## Current evidence ledger

| Claim | State | Evidence required to upgrade |
|---|---|---|
| Mining is disabled | 0 until local process state is inspected | Local process/config inspection, without starting mining |
| 143.9 H/s/W is the break-even threshold | 0 | Original derivation and denominator/source |
| ASUS sustained hashrate | 0 | Repeated offline measurement, separately authorized |
| Whole-system wall watts | 0 | Wall-meter baseline and load samples |
| Marginal wall watts | 0 | Matched idle/load measurements |
| Positive net income | 0 | Verified revenue inputs and all-in cost calculation |
| 16 orchestrator roles / 0 workers connected | 0 | Runtime evidence; unrelated to mining profitability |

**No hardware measurement was performed by this repository change.**
