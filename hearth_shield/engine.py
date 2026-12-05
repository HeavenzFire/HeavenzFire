"""Hearth-Shield coupled resource-network and thermal-field simulator.

Dimensionless research model. It is not a calibrated physical plant or safety controller.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import math
import random
from typing import Any, Iterable


def _finite(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{name} must be numeric")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError(f"{name} must be finite")
    return result


@dataclass(frozen=True)
class Node:
    name: str
    capacity: float
    initial: float
    supply_rate: float
    demand_rate: float

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Node":
        return cls(
            name=str(raw["name"]),
            capacity=_finite(raw["capacity"], "node.capacity"),
            initial=_finite(raw["initial"], "node.initial"),
            supply_rate=_finite(raw["supply_rate"], "node.supply_rate"),
            demand_rate=_finite(raw["demand_rate"], "node.demand_rate"),
        )


@dataclass(frozen=True)
class Edge:
    source: int
    target: int
    transfer_rate: float

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Edge":
        return cls(
            source=int(raw["source"]),
            target=int(raw["target"]),
            transfer_rate=_finite(raw["transfer_rate"], "edge.transfer_rate"),
        )


@dataclass(frozen=True)
class Disturbance:
    start_step: int
    duration: int
    node_index: int | None = None
    supply_multiplier: float = 1.0
    demand_multiplier: float = 1.0
    thermal_pulse: float = 0.0
    disabled_edge_indices: tuple[int, ...] = ()

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Disturbance":
        node = raw.get("node_index")
        return cls(
            start_step=int(raw["start_step"]),
            duration=int(raw.get("duration", 1)),
            node_index=None if node is None else int(node),
            supply_multiplier=_finite(raw.get("supply_multiplier", 1.0), "supply_multiplier"),
            demand_multiplier=_finite(raw.get("demand_multiplier", 1.0), "demand_multiplier"),
            thermal_pulse=_finite(raw.get("thermal_pulse", 0.0), "thermal_pulse"),
            disabled_edge_indices=tuple(int(x) for x in raw.get("disabled_edge_indices", [])),
        )


@dataclass(frozen=True)
class Config:
    nodes: tuple[Node, ...]
    edges: tuple[Edge, ...]
    thermal_initial: tuple[float, ...]
    steps: int = 240
    dt: float = 0.1
    dx: float = 1.0
    diffusivity: float = 0.1
    cooling_rate: float = 0.04
    heat_coupling: float = 0.03
    ambient_temperature: float = 0.0
    recovery_threshold: float = 0.95
    recovery_window: int = 5
    disturbances: tuple[Disturbance, ...] = ()

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Config":
        config = cls(
            nodes=tuple(Node.from_dict(x) for x in raw["nodes"]),
            edges=tuple(Edge.from_dict(x) for x in raw["edges"]),
            thermal_initial=tuple(_finite(x, "thermal_initial") for x in raw["thermal_initial"]),
            steps=int(raw.get("steps", 240)),
            dt=_finite(raw.get("dt", 0.1), "dt"),
            dx=_finite(raw.get("dx", 1.0), "dx"),
            diffusivity=_finite(raw.get("diffusivity", 0.1), "diffusivity"),
            cooling_rate=_finite(raw.get("cooling_rate", 0.04), "cooling_rate"),
            heat_coupling=_finite(raw.get("heat_coupling", 0.03), "heat_coupling"),
            ambient_temperature=_finite(raw.get("ambient_temperature", 0.0), "ambient_temperature"),
            recovery_threshold=_finite(raw.get("recovery_threshold", 0.95), "recovery_threshold"),
            recovery_window=int(raw.get("recovery_window", 5)),
            disturbances=tuple(Disturbance.from_dict(x) for x in raw.get("disturbances", [])),
        )
        config.validate()
        return config

    def validate(self) -> None:
        for name, value in (("dt", self.dt), ("dx", self.dx), ("diffusivity", self.diffusivity),
                            ("cooling_rate", self.cooling_rate), ("heat_coupling", self.heat_coupling),
                            ("ambient_temperature", self.ambient_temperature),
                            ("recovery_threshold", self.recovery_threshold)):
            _finite(value, name)
        count = len(self.nodes)
        if count < 2:
            raise ValueError("at least two network nodes are required")
        if len(self.thermal_initial) != count:
            raise ValueError("thermal_initial length must equal node count")
        if self.steps < 1 or self.recovery_window < 1:
            raise ValueError("steps and recovery_window must be positive integers")
        if self.dt <= 0 or self.dx <= 0 or self.diffusivity < 0:
            raise ValueError("dt and dx must be positive; diffusivity cannot be negative")
        if self.cooling_rate < 0 or self.heat_coupling < 0:
            raise ValueError("cooling_rate and heat_coupling cannot be negative")
        if not 0 < self.recovery_threshold <= 1:
            raise ValueError("recovery_threshold must be in (0, 1]")
        # Explicit 1-D FTCS diffusion stability condition.
        diffusion_number = self.diffusivity * self.dt / (self.dx * self.dx)
        if diffusion_number > 0.5:
            raise ValueError("unstable explicit diffusion step: diffusivity*dt/dx^2 must be <= 0.5")
        if self.dt * self.cooling_rate > 1.0:
            raise ValueError("unstable cooling step: dt*cooling_rate must be <= 1")
        for node in self.nodes:
            for name, value in (("capacity", node.capacity), ("initial", node.initial),
                                ("supply_rate", node.supply_rate), ("demand_rate", node.demand_rate)):
                _finite(value, f"node.{name}")
            if not node.name or node.capacity <= 0:
                raise ValueError("each node needs a name and positive capacity")
            if not 0 <= node.initial <= node.capacity:
                raise ValueError(f"initial stock outside capacity for node {node.name}")
            if node.supply_rate < 0 or node.demand_rate < 0:
                raise ValueError("supply_rate and demand_rate cannot be negative")
        for edge in self.edges:
            _finite(edge.transfer_rate, "edge.transfer_rate")
            if edge.source == edge.target or not (0 <= edge.source < count and 0 <= edge.target < count):
                raise ValueError("edge endpoints must be distinct valid node indices")
            if edge.transfer_rate < 0:
                raise ValueError("edge transfer_rate cannot be negative")
        for event in self.disturbances:
            if event.start_step < 0 or event.duration < 1 or event.start_step >= self.steps:
                raise ValueError("disturbance start_step/duration outside simulation")
            if event.node_index is not None and not 0 <= event.node_index < count:
                raise ValueError("disturbance node_index outside network")
            if event.supply_multiplier < 0 or event.demand_multiplier < 0:
                raise ValueError("disturbance multipliers cannot be negative")
            if any(i < 0 or i >= len(self.edges) for i in event.disabled_edge_indices):
                raise ValueError("disabled edge index outside network")
        for temperature in self.thermal_initial:
            _finite(temperature, "thermal_initial")
        for event in self.disturbances:
            for name, value in (("supply_multiplier", event.supply_multiplier),
                                ("demand_multiplier", event.demand_multiplier),
                                ("thermal_pulse", event.thermal_pulse)):
                _finite(value, name)


def _active_disturbances(config: Config, step: int) -> list[Disturbance]:
    return [event for event in config.disturbances
            if event.start_step <= step < event.start_step + event.duration]


def simulate(config: Config) -> dict[str, Any]:
    """Run one deterministic coupled simulation and return full step history."""
    config.validate()
    stocks = [node.initial for node in config.nodes]
    temperatures = list(config.thermal_initial)
    history: list[dict[str, Any]] = []
    last_disturbance_step = max(
        (min(config.steps - 1, event.start_step + event.duration - 1)
         for event in config.disturbances), default=-1
    )
    spilled_total = 0.0

    for step in range(config.steps):
        active = _active_disturbances(config, step)
        supply_scale = [1.0] * len(config.nodes)
        demand_scale = [1.0] * len(config.nodes)
        disabled_edges: set[int] = set()
        for event in active:
            if event.node_index is not None:
                supply_scale[event.node_index] *= event.supply_multiplier
                demand_scale[event.node_index] *= event.demand_multiplier
            disabled_edges.update(event.disabled_edge_indices)

        for i, node in enumerate(config.nodes):
            stocks[i] += node.supply_rate * supply_scale[i] * config.dt
            if stocks[i] > node.capacity:
                spilled_total += stocks[i] - node.capacity
                stocks[i] = node.capacity

        # Conservative bidirectional exchange: each edge equalizes normalized fill.
        for edge_index, edge in enumerate(config.edges):
            if edge_index in disabled_edges or edge.transfer_rate == 0:
                continue
            i, j = edge.source, edge.target
            ci, cj = config.nodes[i].capacity, config.nodes[j].capacity
            transfer_to_j = (stocks[i] * cj - stocks[j] * ci) / (ci + cj)
            limit = edge.transfer_rate * config.dt
            if transfer_to_j > 0:
                amount = min(transfer_to_j, limit, stocks[i])
                stocks[i] -= amount
                stocks[j] = min(cj, stocks[j] + amount)
            elif transfer_to_j < 0:
                amount = min(-transfer_to_j, limit, stocks[j])
                stocks[j] -= amount
                stocks[i] = min(ci, stocks[i] + amount)

        served: list[float] = []
        requested: list[float] = []
        for i, node in enumerate(config.nodes):
            demand = node.demand_rate * demand_scale[i] * config.dt
            delivery = min(stocks[i], demand)
            stocks[i] -= delivery
            served.append(delivery)
            requested.append(demand)

        requested_total = sum(requested)
        served_total = sum(served)
        service_fraction = 1.0 if requested_total == 0 else served_total / requested_total

        # Explicit 1-D heat equation, insulated/no-flux boundaries, plus cooling
        # and a dimensionless source coupled to each node's delivered fraction.
        r = config.diffusivity * config.dt / (config.dx * config.dx)
        pulse_by_node = [0.0] * len(config.nodes)
        for event in config.disturbances:
            if event.start_step == step and event.thermal_pulse != 0:
                if event.node_index is None:
                    pulse_by_node = [value + event.thermal_pulse for value in pulse_by_node]
                else:
                    pulse_by_node[event.node_index] += event.thermal_pulse
        next_temperature = []
        for i, temperature in enumerate(temperatures):
            left = temperatures[i - 1] if i > 0 else temperature
            right = temperatures[i + 1] if i + 1 < len(temperatures) else temperature
            laplacian = (left - 2.0 * temperature + right) / (config.dx * config.dx)
            local_service = 0.0 if requested[i] == 0 else served[i] / requested[i]
            derivative = (
                config.diffusivity * laplacian
                + config.cooling_rate * (config.ambient_temperature - temperature)
                + config.heat_coupling * local_service
            )
            updated = temperature + config.dt * derivative + pulse_by_node[i]
            next_temperature.append(updated)
        temperatures = next_temperature

        history.append({
            "step": step,
            "time": round((step + 1) * config.dt, 12),
            "service_fraction": service_fraction,
            "requested": requested_total,
            "served": served_total,
            "stocks": list(stocks),
            "temperatures": list(temperatures),
            "max_temperature": max(temperatures),
            "spilled_cumulative": spilled_total,
            "active_disturbances": len(active),
        })

    service_values = [row["service_fraction"] for row in history]
    recovery_step = None
    start = max(0, last_disturbance_step + 1)
    window = config.recovery_window
    for index in range(start, len(service_values) - window + 1):
        if all(value >= config.recovery_threshold
               for value in service_values[index:index + window]):
            recovery_step = index
            break
    metrics = {
        "resilience_index": sum(service_values) / len(service_values),
        "minimum_service_fraction": min(service_values),
        "final_service_fraction": service_values[-1],
        "recovery_step": recovery_step,
        "recovery_time": None if recovery_step is None else round(recovery_step * config.dt, 12),
        "peak_temperature": max(row["max_temperature"] for row in history),
        "spilled_resource_total": spilled_total,
        "total_requested": sum(row["requested"] for row in history),
        "total_served": sum(row["served"] for row in history),
    }
    return {
        "schema": "heavenzfire.hearth-shield.run.v1",
        "model": "dimensionless-coupled-resource-network-thermal-1d",
        "steps": config.steps,
        "dt": config.dt,
        "metrics": metrics,
        "history": history,
    }


def monte_carlo(config: Config, *, trials: int = 100, seed: int = 369) -> dict[str, Any]:
    """Run seeded synthetic single-node supply interruptions; no real-world forecasts."""
    if isinstance(trials, bool) or not isinstance(trials, int) or trials < 1 or trials > 10000:
        raise ValueError("trials must be an integer from 1 to 10000")
    if isinstance(seed, bool) or not isinstance(seed, int):
        raise TypeError("seed must be an integer")
    rng = random.Random(seed)
    resilience: list[float] = []
    recovered = 0
    recovery_times: list[float] = []
    for _ in range(trials):
        node_index = rng.randrange(len(config.nodes))
        start = rng.randint(1, max(1, config.steps // 2))
        duration = rng.randint(1, max(1, config.steps // 5))
        event = Disturbance(
            start_step=start,
            duration=min(duration, config.steps - start),
            node_index=node_index,
            supply_multiplier=rng.uniform(0.0, 0.25),
        )
        trial_config = Config(
            nodes=config.nodes, edges=config.edges, thermal_initial=config.thermal_initial,
            steps=config.steps, dt=config.dt, dx=config.dx,
            diffusivity=config.diffusivity, cooling_rate=config.cooling_rate,
            heat_coupling=config.heat_coupling,
            ambient_temperature=config.ambient_temperature,
            recovery_threshold=config.recovery_threshold,
            recovery_window=config.recovery_window,
            disturbances=(event,),
        )
        metrics = simulate(trial_config)["metrics"]
        resilience.append(metrics["resilience_index"])
        if metrics["recovery_time"] is not None:
            recovered += 1
            recovery_times.append(metrics["recovery_time"])
    mean = sum(resilience) / trials
    variance = sum((value - mean) ** 2 for value in resilience) / trials
    return {
        "schema": "heavenzfire.hearth-shield.monte-carlo.v1",
        "trials": trials,
        "seed": seed,
        "resilience_mean": mean,
        "resilience_population_stddev": math.sqrt(variance),
        "resilience_min": min(resilience),
        "resilience_max": max(resilience),
        "recovery_fraction": recovered / trials,
        "mean_recovery_time": (sum(recovery_times) / len(recovery_times)
                               if recovery_times else None),
        "interpretation": "synthetic scenario ensemble; not a calibrated forecast",
    }


def config_to_dict(config: Config) -> dict[str, Any]:
    """Return a JSON-compatible representation for provenance records."""
    return asdict(config)
