"""Reproducible logical-time benchmark; reports wall time, not speed claims."""
from __future__ import annotations

import json
import platform
import statistics
import time

from simulation_time.clock import SimulationClock
from simulation_time.environment import NetworkProfile, SimulatedNetwork


def run(packet_count: int = 10_000, repeats: int = 3) -> dict:
    samples = []
    digests = []
    delivered = []
    for repeat in range(repeats):
        virtual_days = 30
        virtual_horizon = virtual_days * 24 * 60 * 60
        clock = SimulationClock(max_events_per_advance=packet_count * 3 + 10)
        received = 0

        def receive(_payload):
            nonlocal received
            received += 1

        network = SimulatedNetwork(clock, seed=20261213 + repeat,
                                   profile=NetworkProfile(0.001, 10.0, 0.01))
        network.register("sink", receive)
        started = time.perf_counter()
        for i in range(packet_count):
            at = (i / packet_count) * virtual_horizon
            network.schedule_send(at, "sink", {"sequence": i, "epoch": repeat})
        clock.advance_to(virtual_horizon)
        samples.append(time.perf_counter() - started)
        digests.append(network.replay_digest())
        delivered.append(received)
    median = statistics.median(samples)
    return {
        "python": platform.python_version(), "platform": platform.platform(),
        "packet_count": packet_count, "repeats": repeats,
        "wall_seconds_samples": samples, "wall_seconds_median": median,
        "packets_per_wall_second_median": packet_count / median,
        "delivered_per_repeat": delivered,
        "virtual_days_advanced": virtual_days,
        "virtual_seconds_advanced": virtual_horizon,
        "trace_digests": digests,
        "note": "Logical-time fast-forward only; no physical network or hardware acceleration.",
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, sort_keys=True))
