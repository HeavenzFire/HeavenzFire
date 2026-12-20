"""Seeded, deterministic network/environment model over SimulationClock.

All durations are virtual seconds. This module models message delivery; it does
not create sockets, sleep, or claim to accelerate physical systems.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
import random
from typing import Any, Callable

from .clock import SimulationClock


@dataclass(frozen=True)
class NetworkProfile:
    latency_min: float = 0.001
    latency_max: float = 0.010
    loss_probability: float = 0.0

    def __post_init__(self) -> None:
        for name, value in (("latency_min", self.latency_min), ("latency_max", self.latency_max)):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not self._finite(value):
                raise ValueError(f"{name} must be a finite number")
            if value < 0:
                raise ValueError(f"{name} must be non-negative")
        if self.latency_max < self.latency_min:
            raise ValueError("latency_max must be >= latency_min")
        p = self.loss_probability
        if isinstance(p, bool) or not isinstance(p, (int, float)) or not self._finite(p) or not 0 <= p <= 1:
            raise ValueError("loss_probability must be finite and in [0, 1]")

    @staticmethod
    def _finite(value: int | float) -> bool:
        try:
            return math.isfinite(float(value))
        except (OverflowError, ValueError):
            return False


class SimulatedNetwork:
    """Deterministic seeded packet delivery with bounded clock dispatch."""

    def __init__(self, clock: SimulationClock, *, seed: int, profile: NetworkProfile | None = None) -> None:
        if isinstance(seed, bool) or not isinstance(seed, int):
            raise TypeError("seed must be an integer (bool is not accepted)")
        self.clock = clock
        self.seed = seed
        self.profile = profile or NetworkProfile()
        self._rng = random.Random(seed)
        self._receivers: dict[str, Callable[[dict[str, Any]], Any]] = {}
        self._next_packet_id = 0
        self.trace: list[dict[str, Any]] = []
        self.clock.register("_simulated_network_deliver", self._deliver)
        self.clock.register("_simulated_network_send", self._scheduled_send)

    def register(self, endpoint: str, receiver: Callable[[dict[str, Any]], Any]) -> None:
        if not isinstance(endpoint, str) or not endpoint.strip():
            raise ValueError("endpoint must be a non-empty string")
        if endpoint in self._receivers:
            raise ValueError(f"receiver already registered: {endpoint}")
        if not callable(receiver):
            raise TypeError("receiver must be callable")
        self._receivers[endpoint] = receiver

    def schedule_send(self, at: float, destination: str, payload: dict[str, Any]) -> int:
        """Schedule a send at an absolute virtual timestamp."""
        if destination not in self._receivers:
            raise ValueError(f"unknown destination: {destination}")
        if not isinstance(payload, dict):
            raise TypeError("payload must be a JSON object")
        packet = json.loads(self._canonical(payload))
        return self.clock.schedule(at, "_simulated_network_send",
                                  {"destination": destination, "payload": packet})

    def _scheduled_send(self, event: dict[str, Any]) -> int:
        return self.send(event["destination"], event["payload"])

    def send(self, destination: str, payload: dict[str, Any]) -> int:
        if destination not in self._receivers:
            raise ValueError(f"unknown destination: {destination}")
        if not isinstance(payload, dict):
            raise TypeError("payload must be a JSON object")
        packet = json.loads(self._canonical(payload))
        packet_id = self._next_packet_id
        self._next_packet_id += 1
        dropped = self._rng.random() < self.profile.loss_probability
        latency = self._rng.uniform(self.profile.latency_min, self.profile.latency_max)
        record = {"kind": "send", "packet_id": packet_id, "destination": destination,
                  "at": self.clock.now, "latency": latency, "dropped": dropped,
                  "payload_sha256": hashlib.sha256(self._canonical(packet).encode()).hexdigest()}
        self.trace.append(record)
        if not dropped:
            self.clock.schedule(self.clock.now + latency, "_simulated_network_deliver",
                                {"packet_id": packet_id, "destination": destination, "payload": packet})
        return packet_id

    def _deliver(self, event: dict[str, Any]) -> Any:
        receiver = self._receivers[event["destination"]]
        result = receiver(event["payload"])
        self.trace.append({"kind": "deliver", "packet_id": event["packet_id"],
                           "at": self.clock.now, "destination": event["destination"]})
        return result

    def advance_by(self, delta: float) -> int:
        """Fast-forward virtual time by delta without waiting in wall-clock time."""
        if isinstance(delta, bool) or not isinstance(delta, (int, float)) or not NetworkProfile._finite(delta):
            raise ValueError("delta must be a finite number")
        if delta < 0:
            raise ValueError("delta must be non-negative")
        return self.clock.advance_to(self.clock.now + float(delta))

    def replay_digest(self) -> str:
        data = self._canonical({"seed": self.seed, "profile": self.profile.__dict__, "trace": self.trace})
        return hashlib.sha256(data.encode("utf-8")).hexdigest()

    @staticmethod
    def _canonical(value: Any) -> str:
        try:
            return json.dumps(value, sort_keys=True, separators=(",", ":"),
                              ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError) as exc:
            raise ValueError("payload must be finite JSON-compatible data") from exc
