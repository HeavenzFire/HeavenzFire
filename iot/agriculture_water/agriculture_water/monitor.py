"""Local monitor with freshness and replay protection."""

from dataclasses import dataclass
from typing import Dict, Optional, Tuple

from .alerts import LocalAlert, LocalAlertQueue
from .models import SensorReading
from .rules import Decision, IrrigationPolicy, evaluate_reading


@dataclass(frozen=True)
class MonitorResult:
    accepted: bool
    reason: str
    decision: Optional[Decision] = None


class LocalMonitor:
    def __init__(
        self,
        policy: IrrigationPolicy = IrrigationPolicy(),
        *,
        max_age_seconds: int = 900,
        future_skew_seconds: int = 30,
        alert_capacity: int = 256,
    ) -> None:
        if max_age_seconds < 1 or future_skew_seconds < 0:
            raise ValueError("invalid freshness configuration")
        self.policy = policy
        self.max_age_seconds = max_age_seconds
        self.future_skew_seconds = future_skew_seconds
        self.alerts = LocalAlertQueue(alert_capacity)
        self._last_sequence: Dict[str, int] = {}

    def ingest(self, reading: SensorReading, *, now_epoch: int) -> MonitorResult:
        if isinstance(now_epoch, bool) or not isinstance(now_epoch, int) or now_epoch < 0:
            return MonitorResult(False, "INVALID_LOCAL_CLOCK")
        age = now_epoch - reading.observed_at
        if age > self.max_age_seconds:
            return MonitorResult(False, "STALE_READING")
        if age < -self.future_skew_seconds:
            return MonitorResult(False, "FUTURE_TIMESTAMP")
        previous = self._last_sequence.get(reading.device_id)
        if previous is not None and reading.sequence <= previous:
            return MonitorResult(False, "REPLAY_OR_OUT_OF_ORDER")
        decision = evaluate_reading(reading, self.policy)
        self._last_sequence[reading.device_id] = reading.sequence
        for code in decision.alerts:
            self.alerts.push(LocalAlert(reading.device_id, code, reading.observed_at))
        return MonitorResult(True, "ACCEPTED", decision)
