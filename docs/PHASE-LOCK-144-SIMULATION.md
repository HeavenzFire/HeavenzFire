# 144-Role Phase-Lock Simulation

## Purpose

This module is a reproducible classical simulation of phase coordination across 144 logical roles. It is a test harness for synchronization metrics and recovery behavior. It does not instantiate 144 agents, communicate with devices, read clocks, measure physical oscillators, or demonstrate a physical field effect.

## Model

- 144 logical nodes divided into two coordination domains of 72.
- Each domain uses a fully connected intra-domain graph.
- A deterministic set of 72 one-to-one bridge edges connects the domains.
- Each active node evolves by a discrete-time coupled-phase update:

  `theta_i(t + dt) = wrap(theta_i(t) + dt * (omega_i + K * mean_j(sin(theta_j(t) - theta_i(t)))))`

  The mean is over currently active neighbors. Updates are synchronous: every node reads the previous step's phase vector.
- `omega_i` is a seeded natural-frequency offset. It defaults to zero so the baseline tests isolate coupling behavior.
- `K` is coupling strength and `dt` is the integration step. The implementation rejects nonpositive coupling and `dt > 0.1`; users should still run parameter sweeps before interpreting results.

## Metrics

- **Coherence:** `R = |sum(exp(i * theta_j))| / N_active`, from 0 to 1.
- **Mean phase:** circular mean of active nodes.
- **Maximum and RMS phase error:** absolute circular distance from the active-node mean phase, in radians.
- **Convergence:** first step at which both the configured coherence and maximum-error thresholds are satisfied.
- **Simulated directed messages:** number of neighbor phase reads per update step. This is a model-level communication count, not measured network traffic, latency, energy, or bandwidth.

## Fault and recovery experiment

The API `setNodeAvailability(sim, ids, false)` removes selected nodes from the active coupling graph and metrics. Re-enabling them restores their last simulated phase; the model then measures whether the coupled system reconverges. This is a controlled dropout/rejoin experiment, not a network partition test against real services.

## Reproduce

From the repository root in PowerShell:

```powershell
node --test .\UnifiedField\QuantumLab\public-interest-resilience\phase-lock-144.test.cjs
node -e "const {runSimulation}=require('./UnifiedField/QuantumLab/public-interest-resilience/phase-lock-144.cjs'); console.log(JSON.stringify(runSimulation(), null, 2))"
```

The default seed is 144, coupling is 4, time step is 0.04, bridge count is 72, and the run limit is 3,000 steps. Runs stop at the first step that satisfies both convergence thresholds (set `stopOnConvergence: false` to collect the full configured horizon). The tests include an independent seed, topology symmetry, deterministic trajectories, convergence, frequency heterogeneity, and dropout/rejoin recovery. Exact convergence is conditional on this implementation and parameter set.

## Interpretation limits

- A high coherence score is synchronization within this mathematical model only.
- It does not imply agreement, shared intent, correctness, safety, or beneficial behavior among agents.
- A logical role is not an independently running process or person.
- Simulated message counts do not establish operational overhead.
- No claims are made about quantum behavior, biological rhythms, social systems, physical resonance, or national/global coordination.
- Before using the model to inform production orchestration, run sensitivity sweeps across seeds, coupling values, frequency spreads, bridge counts, dropout patterns, and integration steps; independently review numerical stability and compare against a separately implemented reference model.


## Initial measured run

A local run of commit `cd64f1e06b22d6c8d5cdeb3c5dc760aca96d5336` on the connected Windows host produced the following deterministic observations:

| Frequency spread | Steps to threshold | Coherence | Maximum phase error (rad) | Simulated directed reads |
|---:|---:|---:|---:|---:|
| 0.00 | 83 | 0.983805 | 0.243111 | 860,544 |
| 0.01 | 82 | 0.983849 | 0.243780 | 850,176 |
| 0.05 | 79 | 0.983969 | 0.248345 | 819,072 |
| 0.10 | 99 | 0.980922 | 0.242324 | 1,026,432 |
| 0.20 | 90 | 0.980895 | 0.242574 | 933,120 |

A separate dropout/rejoin run started from seed 7, took 20 initial steps, disabled 18 nodes, ran 300 steps with those nodes inactive, then restored them. Coherence immediately after rejoin was 0.582926 and maximum phase error was 3.029589 radians. The model returned to the declared thresholds after 379 further steps (coherence 0.980053; maximum error 0.200069 radians).

These are single-seed, single-configuration observations, not a statistical guarantee. The baseline passes the selected threshold with limited margin (maximum error 0.2431 rad against a 0.25 rad limit). Broader parameter and seed sweeps remain required before production use.
