# W5-14 — Waste-Heat Recovery and Compute Heat Reuse

**Status:** engineering design + screening calculator; no hardware deployment or measured recovery claimed.  
**Branch:** `worker/W5-14-waste-heat-recovery-20261214`  
**Boundary:** branch-only. Do not merge to `main`; Muse review and Zach approval remain external gates.

## 1. Design objective

Recover useful energy from unavoidable compute and facility heat without claiming that heat is electricity. Prefer the highest-value use that matches the temperature grade:

1. **Direct heat reuse** through a plate heat exchanger when source and load temperatures permit.
2. **Heat pump** when the sink requires a higher delivery temperature; meter compressor and auxiliaries separately.
3. **ORC** only when a sufficiently hot, stable source and adequate temperature span justify the expander, condenser, pumps, controls, and cooling parasitics.
4. **Thermoelectric generator (TEG)** for niche low-maintenance/remote sensing or where solid-state simplicity matters; expect modest output and compare its net watts against added thermal resistance and cooling penalty.

The system must never count the same heat twice (e.g. as both ORC input and direct-use heat).

## 2. System topology

```text
Compute IT load
   │  (IT electricity, workload, inlet/outlet temperatures)
   ▼
Cold plate / rear-door HX / air-to-liquid HX
   │
   ├── primary cooling path (must preserve chip thermal limits)
   │
   ▼
Isolated secondary water/glycol loop
   │  flow + supply/return temperature + pressure
   ▼
Recovery manifold + bypass + isolation valves
   ├── direct-use plate HX ───────────────► low-temp building/process load
   ├── heat-pump evaporator → compressor ► upgraded heat → storage/load
   ├── ORC evaporator → expander/generator ► net electricity; condenser heat → load
   └── TEG hot/cold plates ───────────────► DC converter → metered net electricity
                                           │
                                           ▼
                                   residual heat / rejection
```

Use hydraulically isolated loops, leak detection, expansion vessel, pressure relief, fail-safe bypass, and independent IT cooling. Recovery failure must not impair compute cooling. Use a three-way bypass that defaults to the proven cooling path on loss of power, sensor fault, or controller fault.

## 3. Technology selection gates

| Technology | Best-fit conditions | Output | Main penalties / rejection gates |
|---|---|---|---|
| Direct heat exchanger | Sink temperature below source temperature with adequate approach margin | Useful heat (kWth) | Pipe loss, fouling, pumping, seasonal load mismatch |
| Heat pump | Heat is useful but too cool for the sink | Upgraded useful heat; COP = delivered heat / electrical input | Compressor power, refrigerant safety, source cooling, high lift lowers COP |
| ORC | Stable medium/high-grade heat and adequate source-to-sink temperature span | Net electricity | Low conversion efficiency at low grade; expander, pump, condenser and cooling loads; working-fluid safety |
| TEG | Small gradients, remote/solid-state use, low maintenance priority | DC electricity | Low conversion efficiency, contact resistance, thermal resistance can worsen cooling; converter losses |

**Default for typical warm-water compute loops (roughly 30–60 °C):** investigate direct reuse first, then a heat pump if a real thermal customer needs a higher supply temperature. Do not assume ORC or TEG is economic merely because it produces electricity. The useful thermal product may be worth substantially more than low-grade electricity.

## 4. Thermodynamic limits

All calculations use absolute temperature in kelvin.

- Carnot heat-engine ceiling: `eta_C = 1 - T_cold / T_hot`. Real ORC/TEG performance is strictly lower after finite heat-exchanger approaches and component losses.
- Maximum work (exergy) associated with heat `Q` supplied isothermally at `T_source` relative to ambient `T0`: `B = Q × (1 - T0/T_source)`. Low-grade heat has low work potential even when its energy quantity is large.
- Heat-pump heating COP ceiling: `COP_H,Carnot = T_hot / (T_hot - T_cold)`. Real COP is lower; actual COP must be measured at the system boundary, including pumps, fans, controls, defrost (if applicable), and standby.
- Heat balance: `Q_out ≈ Q_source + W_electric` for a steady heat pump. A COP above the Carnot ceiling indicates a boundary, sensor, or calculation error.
- Heat rate for a single-phase fluid: `Q̇ = ṁ × cp × ΔT`. Use calibrated flow and paired temperature sensors; account for glycol concentration and temperature-dependent heat capacity.
- No universal TEG or ORC efficiency is hard-coded. Use measured gross generation and parasitic loads. Screening assumptions must be labeled and replaced by vendor curves or test data.

Illustration only: a 50 °C source against a 25 °C environment has a Carnot ceiling of about 7.7% for conversion to work. Actual low-temperature ORC/TEG net efficiency is lower. This is why heat reuse/heat pumps usually deserve first evaluation.

## 5. Compute heat reuse

- Treat essentially all IT electrical input as eventual heat at the facility boundary, but distinguish IT load from total facility load.
- Capture heat at the highest practical temperature without increasing chip junction temperature, throttling, leak risk, or cooling pressure drop.
- Prefer liquid cooling or rear-door heat exchangers where deployment economics justify them; do not retrofit a recovery loop into a safety-critical cooling circuit without independent bypass.
- Match heat supply to a real demand: domestic hot water preheat, space heating, greenhouse/process low-temperature loads, or thermal storage. Model distance, pipe insulation, return temperature, seasonal availability, and backup heat.
- Heat pumps upgrade temperature, not energy for free: include their electricity in net system energy and carbon accounting.
- If ORC is selected, evaluate condenser heat as a separate lower-temperature product; do not add it to ORC electrical output or count it twice.

## 6. Metering and evidence

Use a local-only, append-only measurement ledger. No user identity, workload content, hostnames, IP addresses, or per-user activity is needed. Aggregate by physical recovery circuit and time bucket.

Required independent meters:
- IT electrical input (kWh), facility/recovery auxiliaries (kWh), heat-pump compressor (kWh), ORC/TEG generator output (kWh), inverter/converter output, and grid import/export where applicable.
- Source and sink supply/return temperatures, mass/volume flow, pressure, ambient reference temperature, and operating state.
- Meter IDs are equipment-local pseudonyms; calibration date, accuracy class, units, sampling interval, and clock quality are mandatory metadata.

Derived KPIs:
- Thermal power: `m_dot × cp × (T_supply - T_return)`.
- Reused heat (kWhth): time integral of delivered thermal power that actually displaces another heat source.
- Heat-pump COP: useful delivered heat / all heat-pump electrical input.
- ORC/TEG net electric: generator output minus all dedicated parasitics and conversion losses.
- Energy Reuse Factor (ERF): externally reused energy / total data-centre energy, with the data-centre boundary stated.
- Waste-heat reuse rate: actually reused heat / technically reusable heat.
- Net avoided energy/emissions: report only against a declared displaced baseline and location/time-specific factor; show gross and net separately.

Never infer savings from heat captured alone. Heat is counted as reused only when a metered external load accepts it and it substitutes for an otherwise-required energy input.

## 7. Controls, safety, and reliability

- Independent IT cooling remains primary; recovery loop is optional and fail-open to bypass.
- High/low temperature, low flow, high pressure, leak, sensor disagreement, pump fault, and loss-of-comms alarms force safe bypass.
- Use over-temperature and minimum-flow interlocks at the equipment boundary; do not let an optimizer override them.
- Pressure-rated components, relief devices, glycol compatibility, water treatment, Legionella controls for potable-water interfaces, refrigerant classification, leak detection, and applicable electrical/mechanical codes require qualified engineering review.
- ORC working-fluid choice requires flammability/toxicity/GWP/pressure and local code review; this document does not specify a fluid or authorize a pressure system.
- Controller is deterministic and auditable. No cloud telemetry; signed local configuration and calibration records.

## 8. Acceptance tests

1. Unit conversions and heat-rate calculation match hand calculations.
2. Carnot efficiency and heat-pump COP limits reject invalid temperature ordering and impossible measured COP.
3. Net ORC/TEG output subtracts every declared parasitic; negative net output is retained as a loss, not clamped to zero.
4. Energy ledger rejects missing units, non-monotonic timestamps, negative cumulative meter deltas, and duplicate event IDs.
5. Fail-safe state bypasses recovery while preserving primary cooling.
6. Metered useful heat cannot exceed source heat plus pump electrical input within declared uncertainty.
7. Reporting separates measured, modeled, estimated, and unavailable values.

## 9. References

- ITU-T L.1328 (2025), *Specification for waste heat reuse in telecommunication rooms and data centres*: low-grade 30–80 °C sources, ERF and reuse metrics, direct/heat-pump pathways.
- ITU-T L.1328 implementation metrics: ERF = reused energy / total data-centre energy; define boundary and exclude external temperature-upgrade equipment from the numerator boundary.
- Open Compute Project, *Water-Heat-Energy Overview* (March 2026): ORC needs meaningful temperature span; heat transformation has water/energy footprint.
- Hong et al., *Thermal design-based waste heat utilization strategies for liquid-cooled data centers in third-generation district heating networks* (2026): 50–60 °C liquid-cooled sources; heat-pump vs ORC choice depends on operating and market conditions.

## 10. Evidence status

This branch contains a design and deterministic screening calculator. No physical system, sensor, calibration, heat customer, vendor performance curve, financial return, or real-world energy saving has been measured or validated by this commit. Muse review, integration testing against the deployed UnifiedField service, and Zach approval are pending.
