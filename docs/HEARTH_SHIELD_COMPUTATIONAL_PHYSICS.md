# Hearth-Shield Computational Physics v0.1

## Purpose

Hearth-Shield is a local, deterministic research simulator for coupled resource-network resilience and one-dimensional thermal diffusion. "Hearth", "Shield", "Lifeline", and "Beacon" are subsystem names and an ethical dedication; they do not imply emergency-response capability, supernatural effects, or protection of real infrastructure.

## Model

The model is deliberately dimensionless. State values are normalized research variables, not measured kWh, watts, degrees Celsius, medical outcomes, or operational service levels.

### Resource network

Each node has normalized stock (s_i), capacity (C_i), supply rate (u_i), and demand rate (d_i). At each fixed step:

1. Supply is added and stock is clamped to capacity; overflow is recorded.
2. Each enabled edge transfers stock from higher normalized fill to lower normalized fill, bounded by its transfer rate and time step.
3. Demand is served up to available stock.

For an edge joining nodes (i,j), the equalization amount is computed from their normalized fill fractions and is limited by the edge transfer capacity. Transfers are conservative in the absence of capacity clipping.

### Thermal field

A one-dimensional explicit finite-difference heat equation is used:

[
\frac{d\theta_i}{dt} =
\alpha \frac{\theta_{i-1}-2\theta_i+\theta_{i+1}}{\Delta x^2}
+ k_c(\theta_a-\theta_i) + k_h f_i
]

where (f_i) is the local served-demand fraction. Boundaries are insulated (zero flux). Thermal coupling is a dimensionless illustrative coupling term, not a calibrated constitutive law.

The explicit diffusion stability condition is enforced:

[
\alpha\Delta t/(\Delta x)^2 \leq 1/2
]

The cooling step is also bounded. A future calibrated physical model would require units, material properties, geometry, boundary conditions, and validation data.

### Disruptions and recovery

A disturbance can temporarily scale one node's supply/demand, disable selected edges, and apply an instantaneous thermal pulse at its start step. If a node index is supplied, the pulse is local to that node; otherwise it is applied uniformly. Multiple disturbances are deterministic and applied in declared order.

- Resilience index: mean served-demand fraction over the simulated horizon.
- Minimum service: worst per-step served-demand fraction.
- Recovery: first step after the final disturbance at which the service fraction remains above a configurable threshold for a fixed window.
- Peak temperature and resource spill are reported as model-state diagnostics.

### Monte Carlo ensemble

The seeded Monte Carlo runner generates synthetic, single-node supply interruptions. It reports the sample distribution of resilience and recovery statistics. It is a scenario ensemble, not a calibrated probability of real-world failure or forecast.

## Run on Windows PowerShell

From the repository root, with Python 3.10+:

```powershell
python -m unittest tests.test_hearth_shield -v
python -m hearth_shield.run --scenario .\examples\hearth-shield-baseline.json --trials 64 --seed 369 --output .\artifacts\hearth-shield-run.json
```

The engine uses only the Python standard library. The generated artifact is a local experiment output and should be reviewed before sharing.

## Reproducibility

- Fixed-step deterministic integration.
- Stable iteration order for nodes, edges, and disturbances.
- Explicit Monte Carlo seed.
- JSON scenario and output schema are versioned.
- No wall-clock timestamp or machine-specific paths are embedded in result content.

## Limitations and gates

- Synthetic values only; no sensor ingestion or real infrastructure data.
- No parameter calibration, empirical validation, dimensional analysis for a specific physical plant, or peer review.
- No autonomous actuation, control of equipment, medical guidance, or emergency-response use.
- No claim of physical accuracy beyond the stated numerical scheme and tested invariants.
- Before real-world application: specify physical units, calibrate against trusted measurements, perform convergence and sensitivity studies, quantify uncertainty, independently review the model, and retain human operational authority.
