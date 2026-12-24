# Simulation-time runtime v0.2

A local-first deterministic logical-time scheduler and seeded network model. It is a test harness for event-driven environments, not a physical clock, network emulator, sandbox, or production orchestrator.

## Capabilities

- Monotonic virtual time; `advance_to` and `SimulatedNetwork.advance_by` do not sleep.
- Events are ordered by virtual timestamp and insertion sequence.
- `schedule_send` places packet transmissions at absolute virtual timestamps; seeded delivery then applies configured latency and packet loss.
- `NetworkProfile` validates finite non-negative latency bounds and loss probability in `[0, 1]`.
- `random.Random(seed)` makes a scenario reproducible in the same supported Python runtime; change the seed to explore alternate deterministic scenarios.
- Canonical JSON packet payloads and SHA-256 replay digests support run comparison. Digests are integrity checks, not signatures or proof of authorship.
- The existing scheduler event budget also bounds network sends and deliveries. Callbacks remain synchronous and must be trusted and bounded.

## Example

```python
from simulation_time.clock import SimulationClock
from simulation_time.environment import NetworkProfile, SimulatedNetwork

clock = SimulationClock(max_events_per_advance=100_000)
received = []
network = SimulatedNetwork(
    clock, seed=20261213,
    profile=NetworkProfile(latency_min=0.001, latency_max=0.250,
                           loss_probability=0.01),
)
network.register("worker-b", received.append)
network.schedule_send(86_400, "worker-b", {"day": 1})
network.schedule_send(2 * 86_400, "worker-b", {"day": 2})
clock.advance_to(30 * 86_400)  # fast-forward 30 virtual days; no wall-clock sleep
print(len(received), network.replay_digest())
```

One `SimulatedNetwork` instance owns the reserved clock handler names `_simulated_network_send` and `_simulated_network_deliver`; use one network per clock and register multiple endpoints on it.

## Validation

From the repository root (Python 3.10+):

```sh
python -m unittest tests.test_simulation_time_clock tests.test_simulation_time_environment -v
python -m benchmarks.benchmark_simulation_time
```

The test suite now includes exact seeded replay of scheduled sends across two endpoints, stable same-timestamp insertion order, rejection of invalid timestamps and non-JSON payloads, total packet loss, malformed profiles, and event-budget exhaustion. The benchmark schedules 10,000 sends across 30 virtual days, advances the clock through the full horizon, and reports wall-clock measurements, delivery counts, and replay digests. It intentionally reports logical-time fast-forward only; it does not claim to accelerate physical networking or hardware. Results vary by host and Python runtime.

## Observed local benchmark

Latest observed run on Python 3.13.5 / Linux x86_64 (3 repeats): 10,000 scheduled packets per run; 30 virtual days (2,592,000 virtual seconds) advanced; median wall time 1.8462 s; median throughput 5,416.5 scheduled packets/wall-second; delivered packets 9,892 / 9,901 / 9,923 with 1% configured packet loss. This is a single-host measurement, not a portable performance guarantee; the previous run was faster, demonstrating host-load variance.

## Limits

This models packet scheduling and probabilistic loss in-process. It does not create sockets, model congestion control, queues at the OS/kernel level, cryptographic transport, real distributed clocks, CPU time dilation, or adversarial process isolation. Event-count limits do not bound callback CPU time or memory use. The trace digest is not a digital signature.
