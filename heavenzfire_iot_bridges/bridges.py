"""Safe, transport-neutral bridges from local device networks to MQTT/CoAP.

Radio stacks and vendor SDKs are intentionally injected by the host application.
This module never scans, pairs, or actuates hardware by itself.
"""
from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass, field
from enum import Enum
import hashlib
import json
import time
from typing import Any, Mapping, Protocol


class BridgeState(str, Enum):
    DISCONNECTED = "disconnected"
    ONLINE = "online"
    OFFLINE = "offline"
    LOCKED = "locked"


@dataclass(frozen=True)
class BridgeConfig:
    bridge_id: str
    allowed_device_ids: frozenset[str]
    max_queue: int = 256
    event_ttl_seconds: int = 3600
    dedupe_window: int = 2048
    allow_remote_commissioning: bool = False

    def __post_init__(self) -> None:
        if not self.bridge_id.strip():
            raise ValueError("bridge_id is required")
        if self.max_queue < 1 or self.event_ttl_seconds < 1 or self.dedupe_window < 1:
            raise ValueError("queue, TTL, and dedupe limits must be positive")


@dataclass(frozen=True)
class CommissioningGrant:
    """Short-lived authorization supplied after local, human-controlled approval."""
    device_id: str
    owner_confirmed: bool
    physical_presence_confirmed: bool
    expires_at: float
    proof_id: str

    def valid(self, now: float | None = None) -> bool:
        return bool(
            self.device_id and self.owner_confirmed and
            self.physical_presence_confirmed and self.proof_id and
            self.expires_at > (time.time() if now is None else now)
        )


@dataclass(frozen=True)
class BridgeEvent:
    protocol: str
    bridge_id: str
    device_id: str
    event_type: str
    payload: Mapping[str, Any]
    observed_at: float
    event_id: str
    schema_version: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": self.schema_version,
            "protocol": self.protocol,
            "bridge_id": self.bridge_id,
            "device_id": self.device_id,
            "event_type": self.event_type,
            "payload": dict(self.payload),
            "observed_at": self.observed_at,
            "event_id": self.event_id,
        }


class CorePublisher(Protocol):
    def publish(self, event: BridgeEvent) -> None: ...


class InMemoryPublisher:
    """Deterministic test/local sink; production transports are injected separately."""
    def __init__(self) -> None:
        self.events: list[BridgeEvent] = []

    def publish(self, event: BridgeEvent) -> None:
        self.events.append(event)


class MQTTCoAPPublisher:
    """Fail-closed facade over explicitly supplied MQTT and/or CoAP clients.

    Clients must expose publish(topic, bytes, qos=...) and post(uri, bytes).
    No network client is created and no endpoint is inferred by this class.
    """
    def __init__(self, *, mqtt_client: Any = None, coap_client: Any = None,
                 mqtt_topic: str = "heavenzfire/iot/events",
                 coap_uri: str | None = None) -> None:
        if mqtt_client is None and coap_client is None:
            raise ValueError("at least one explicitly configured transport is required")
        if coap_client is not None and not coap_uri:
            raise ValueError("coap_uri is required when CoAP is enabled")
        self.mqtt_client, self.coap_client = mqtt_client, coap_client
        self.mqtt_topic, self.coap_uri = mqtt_topic, coap_uri

    def publish(self, event: BridgeEvent) -> None:
        body = json.dumps(event.to_dict(), sort_keys=True, separators=(",", ":")).encode()
        # A transport exception propagates: the bridge queues the event for retry.
        if self.mqtt_client is not None:
            self.mqtt_client.publish(self.mqtt_topic, body, qos=1)
        if self.coap_client is not None:
            self.coap_client.post(self.coap_uri, body)


class ProtocolAdapter:
    protocol = "generic"

    def __init__(self, config: BridgeConfig, publisher: CorePublisher) -> None:
        self.config, self.publisher = config, publisher
        self.state = BridgeState.DISCONNECTED
        self._queue: OrderedDict[str, tuple[float, BridgeEvent]] = OrderedDict()
        self._seen: OrderedDict[str, None] = OrderedDict()

    def set_online(self, online: bool) -> None:
        self.state = BridgeState.ONLINE if online else BridgeState.OFFLINE
        if online:
            self.flush()

    def commission(self, grant: CommissioningGrant, *, now: float | None = None) -> None:
        if self.config.allow_remote_commissioning:
            raise PermissionError("remote commissioning is intentionally unsupported")
        if not grant.valid(now):
            raise PermissionError("commissioning requires valid owner + physical-presence approval")
        if grant.device_id not in self.config.allowed_device_ids:
            raise PermissionError("device is not in this bridge's owner-authorized allowlist")

    def ingest(self, device_id: str, event_type: str, payload: Mapping[str, Any],
               *, observed_at: float | None = None) -> BridgeEvent:
        if self.state == BridgeState.LOCKED:
            raise PermissionError("bridge is locked")
        if device_id not in self.config.allowed_device_ids:
            raise PermissionError("device is not owner-authorized")
        if not event_type or not isinstance(payload, Mapping):
            raise ValueError("event_type and mapping payload are required")
        timestamp = time.time() if observed_at is None else observed_at
        canonical = json.dumps(
            [self.protocol, self.config.bridge_id, device_id, event_type, dict(payload), timestamp],
            sort_keys=True, separators=(",", ":"), default=str,
        )
        digest = hashlib.sha256(canonical.encode()).hexdigest()
        event = BridgeEvent(self.protocol, self.config.bridge_id, device_id,
                            event_type, dict(payload), timestamp, digest)
        if digest in self._seen:
            return event
        self._remember(digest)
        if self.state == BridgeState.ONLINE:
            try:
                self.publisher.publish(event)
            except Exception:
                self._enqueue(event)
                self.state = BridgeState.OFFLINE
        else:
            self._enqueue(event)
        return event

    def flush(self, *, now: float | None = None) -> int:
        clock = time.time() if now is None else now
        sent = 0
        for event_id, (queued_at, event) in list(self._queue.items()):
            if clock - queued_at > self.config.event_ttl_seconds:
                del self._queue[event_id]
                continue
            try:
                self.publisher.publish(event)
            except Exception:
                self.state = BridgeState.OFFLINE
                break
            del self._queue[event_id]
            sent += 1
        return sent

    def _enqueue(self, event: BridgeEvent) -> None:
        if event.event_id in self._queue:
            return
        while len(self._queue) >= self.config.max_queue:
            self._queue.popitem(last=False)
        self._queue[event.event_id] = (time.time(), event)

    def _remember(self, event_id: str) -> None:
        self._seen[event_id] = None
        while len(self._seen) > self.config.dedupe_window:
            self._seen.popitem(last=False)

    @property
    def queued_count(self) -> int:
        return len(self._queue)


class ThreadAdapter(ProtocolAdapter):
    protocol = "thread"


class MatterAdapter(ProtocolAdapter):
    protocol = "matter"


class ZigbeeAdapter(ProtocolAdapter):
    protocol = "zigbee"


class ZWaveAdapter(ProtocolAdapter):
    protocol = "zwave"


class LoRaAdapter(ProtocolAdapter):
    protocol = "lora"
