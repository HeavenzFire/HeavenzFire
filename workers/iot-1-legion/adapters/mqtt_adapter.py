"""Policy-gated MQTT adapter plus deterministic in-memory broker simulator.

The adapter uses paho-mqtt when installed. It never chooses a broker address;
the caller must supply an owner-approved endpoint and TLS configuration.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Callable
from legion_core import Decision, Policy


class MQTTAdapter:
    def __init__(self, policy: Policy, device_id: str, client=None):
        self.policy, self.device_id, self.client = policy, device_id, client

    def publish(self, topic: str, payload: bytes, qos: int = 0):
        if self.policy.authorize_message(self.device_id, topic, "publish") != Decision.ALLOW:
            raise PermissionError("Legion denied MQTT publish")
        if self.client is None:
            raise RuntimeError("No MQTT transport configured; install paho-mqtt and inject a configured client")
        return self.client.publish(topic, payload, qos=qos)

    def subscribe(self, topic: str, callback: Callable, qos: int = 0):
        if self.policy.authorize_message(self.device_id, topic, "subscribe") != Decision.ALLOW:
            raise PermissionError("Legion denied MQTT subscribe")
        if self.client is None:
            raise RuntimeError("No MQTT transport configured; install paho-mqtt and inject a configured client")
        return self.client.subscribe(topic, qos=qos), callback


@dataclass
class SimulatedMQTTBroker:
    """In-memory broker model for deterministic policy and routing tests."""
    policy: Policy
    subscriptions: dict[str, list[tuple[str, Callable]]] = field(default_factory=dict)
    delivered: list[tuple[str, str, bytes]] = field(default_factory=list)

    def subscribe(self, device_id: str, topic: str, callback: Callable):
        if self.policy.authorize_message(device_id, topic, "subscribe") != Decision.ALLOW:
            raise PermissionError("broker denied subscription")
        self.subscriptions.setdefault(topic, []).append((device_id, callback))

    def publish(self, device_id: str, topic: str, payload: bytes):
        if self.policy.authorize_message(device_id, topic, "publish") != Decision.ALLOW:
            raise PermissionError("broker denied publication")
        self.delivered.append((device_id, topic, payload))
        for _subscriber, callback in self.subscriptions.get(topic, []):
            callback(topic, payload)
