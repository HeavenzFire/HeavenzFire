# Classical Compute Runtime (W6-8)

Local-first orchestration primitives for CPU/GPU workloads and iterative
quantum-classical algorithms. This is an additive module beside the existing
Quantum Bridge scheduler; it does not replace its serial quantum job queue.

## Components

- `ComputeOrchestrator`: bounded submission and device routing.
- `CpuExecutor`: standard-library thread pool for Python-callable workloads.
- `CupyExecutor`: optional lazy CUDA adapter; requires a working CuPy/CUDA stack.
- `run_hybrid`: bounded quantum-evaluation / classical-update loop.
- `EnergyMeter`: integrates externally supplied power samples using the
  trapezoidal rule. Without a real sensor source, energy is reported as
  unavailable, never estimated or fabricated.

## Quick start

Run from `UnifiedField/QuantumLab`:

```python
from quantum.bridge.compute_runtime import ComputeOrchestrator, ComputePolicy

runtime = ComputeOrchestrator(ComputePolicy(device="auto", max_workers=2))
try:
    task = runtime.submit(sum, [1, 2, 3])
    print(task["device"], task["future"].result())
finally:
    runtime.close()
```

Hybrid loop contract:

```python
report = runtime.run_hybrid(
    initial_parameters,
    quantum_step=lambda params, i: quantum_backend.evaluate(params),
    classical_step=lambda params, result, i: optimizer.update(params, result),
    max_rounds=50,
    objective=lambda result: result["loss"],
    tolerance=1e-5,
)
```

The supplied `quantum_step` may call the existing simulator, a remote service,
or a separately configured hardware provider. This module itself makes no
hardware availability claim and does not silently route to a network service.

## Scheduling and energy policy

- CPU is the default and the fallback for `device="auto"`.
- GPU is selected only if CuPy is installed, CUDA reports a visible device,
  and policy permits GPU use. Explicit GPU requests fail closed on any issue.
- Pending work is bounded by `max_pending`; worker count is bounded by
  `max_workers`. Queue saturation rejects new submissions.
- Hybrid loops have a strict round cap and optional elapsed-time deadline.
- Energy is reported in joules only after at least two valid caller-provided
  watts samples. This is a host-meter integration, not GPU board telemetry.
- No telemetry, cloud scheduler, background daemon, or external dependency is
  enabled by default.

## Honest limits

- CPU executor is thread-based; Python CPU-bound code may remain constrained by
  the GIL. Use native numerical libraries or process isolation for CPU parallelism.
- GPU functions must accept the CuPy module as their first argument and manage
  device arrays explicitly. GPU availability has not been assumed or tested.
- No automatic memory/VRAM estimator, thermal governor, power cap, preemption,
  cross-process distributed scheduler, or QPU adapter is included.
- A hybrid control loop is orchestration, not proof of quantum advantage.
- Energy readings are only as accurate as the supplied sensor, sampling cadence,
  and power source. No readings means `measurement=unavailable`.

## Tests

```powershell
python -m unittest quantum.tests.test_compute_runtime -v
python -m unittest discover -s quantum/tests -v
```
