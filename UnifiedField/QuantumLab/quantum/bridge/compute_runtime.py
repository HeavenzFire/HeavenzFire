"""Local-first CPU/GPU dispatch and bounded hybrid quantum-classical loops.

GPU support is optional and lazy-loaded through CuPy. No telemetry, remote
scheduler, or hardware-quantum claim is made by this module.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, Future
from dataclasses import dataclass, asdict
from time import monotonic
from typing import Any, Callable, Optional
import importlib.util
import threading
import uuid


class ResourceUnavailable(RuntimeError):
    pass


class BudgetExceeded(RuntimeError):
    pass


@dataclass(frozen=True)
class ComputePolicy:
    device: str = "auto"             # auto | cpu | gpu
    max_workers: int = 2
    max_pending: int = 8
    max_job_seconds: float = 300.0
    allow_gpu: bool = True

    def __post_init__(self):
        if self.device not in {"auto", "cpu", "gpu"}:
            raise ValueError("device must be auto, cpu, or gpu")
        if not 1 <= self.max_workers <= 64:
            raise ValueError("max_workers must be in [1, 64]")
        if not 1 <= self.max_pending <= 1024:
            raise ValueError("max_pending must be in [1, 1024]")
        if self.max_job_seconds <= 0:
            raise ValueError("max_job_seconds must be positive")


class CpuExecutor:
    name = "cpu"

    def __init__(self, max_workers: int = 2):
        self._pool = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="hf-cpu")

    def submit(self, fn: Callable, *args, **kwargs) -> Future:
        return self._pool.submit(fn, *args, **kwargs)

    def close(self):
        self._pool.shutdown(wait=True, cancel_futures=True)


class CupyExecutor:
    """Explicit optional GPU adapter. Functions receive the imported cupy module."""
    name = "gpu"

    def __init__(self):
        if importlib.util.find_spec("cupy") is None:
            raise ResourceUnavailable("CuPy is not installed")
        import cupy  # optional dependency; import only on explicit GPU selection
        try:
            if cupy.cuda.runtime.getDeviceCount() < 1:
                raise ResourceUnavailable("no CUDA device is visible")
        except Exception as exc:
            raise ResourceUnavailable(f"CUDA unavailable: {exc}") from exc
        self.xp = cupy

    def submit(self, fn: Callable, *args, **kwargs) -> Future:
        # Run CUDA work on a dedicated host thread; synchronize before publishing.
        pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="hf-gpu")
        future = pool.submit(fn, self.xp, *args, **kwargs)
        future.add_done_callback(lambda _: pool.shutdown(wait=False))
        return future

    def close(self):
        self.xp.cuda.Stream.null.synchronize()


class EnergyMeter:
    """Integrates caller-supplied watts samples. No sensor means no energy claim."""
    def __init__(self, watts_source: Optional[Callable[[], Optional[float]]] = None):
        self._source = watts_source
        self._last_t = None
        self._last_w = None
        self.joules = 0.0
        self.samples = 0
        self._lock = threading.Lock()

    def sample(self) -> Optional[float]:
        if self._source is None:
            return None
        watts = self._source()
        if watts is None or watts < 0:
            return None
        now = monotonic()
        with self._lock:
            if self._last_t is not None:
                self.joules += (self._last_w + watts) * 0.5 * (now - self._last_t)
            self._last_t, self._last_w = now, float(watts)
            self.samples += 1
            return self.joules

    def report(self) -> dict:
        return {
            "measurement": "measured" if self.samples >= 2 else "unavailable",
            "joules": round(self.joules, 6) if self.samples >= 2 else None,
            "samples": self.samples,
            "method": "trapezoidal integration of caller-supplied watts" if self.samples else None,
        }


class ComputeOrchestrator:
    def __init__(self, policy: ComputePolicy = ComputePolicy(),
                 energy_meter: Optional[EnergyMeter] = None):
        self.policy = policy
        self.energy = energy_meter or EnergyMeter()
        self.cpu = CpuExecutor(policy.max_workers)
        self.gpu = None
        self._pending = 0
        self._lock = threading.Lock()
        self._closed = False

    def _select(self, device: Optional[str]):
        choice = device or self.policy.device
        if choice == "auto":
            # Conservative: CPU is default; GPU only when explicitly allowed
            # and CuPy+CUDA are demonstrably present.
            if self.policy.allow_gpu and importlib.util.find_spec("cupy") is not None:
                try:
                    self.gpu = self.gpu or CupyExecutor()
                    return self.gpu
                except ResourceUnavailable:
                    pass
            return self.cpu
        if choice == "cpu":
            return self.cpu
        if choice == "gpu":
            if not self.policy.allow_gpu:
                raise ResourceUnavailable("GPU use disabled by policy")
            self.gpu = self.gpu or CupyExecutor()
            return self.gpu
        raise ValueError("unknown device")

    def submit(self, fn: Callable, *args, device: Optional[str] = None, **kwargs):
        if self._closed:
            raise RuntimeError("orchestrator is closed")
        with self._lock:
            if self._pending >= self.policy.max_pending:
                raise BudgetExceeded("pending compute queue is full")
            self._pending += 1
        try:
            executor = self._select(device)
            self.energy.sample()
            future = executor.submit(fn, *args, **kwargs)
        except Exception:
            with self._lock:
                self._pending -= 1
            raise

        def done(_):
            try:
                self.energy.sample()
            finally:
                with self._lock:
                    self._pending -= 1
        future.add_done_callback(done)
        return {"task_id": uuid.uuid4().hex, "device": executor.name, "future": future}

    def run_hybrid(self, initial_parameters: Any, *,
                   classical_step: Callable[[Any, dict, int], Any],
                   quantum_step: Callable[[Any, int], dict],
                   max_rounds: int = 20,
                   objective: Optional[Callable[[dict], float]] = None,
                   tolerance: float = 1e-6,
                   deadline_seconds: Optional[float] = None) -> dict:
        """Alternate QPU/simulator evaluation and classical update.

        quantum_step(parameters, round_index) must return a result dict.
        classical_step(parameters, result, round_index) returns next parameters.
        """
        if not 1 <= max_rounds <= 10000:
            raise ValueError("max_rounds must be in [1, 10000]")
        if tolerance < 0:
            raise ValueError("tolerance cannot be negative")
        started = monotonic()
        params = initial_parameters
        history = []
        previous = None
        stop_reason = "max_rounds"
        for index in range(max_rounds):
            if deadline_seconds is not None and monotonic() - started >= deadline_seconds:
                stop_reason = "deadline"
                break
            self.energy.sample()
            result = quantum_step(params, index)
            if not isinstance(result, dict):
                raise TypeError("quantum_step must return a dict")
            value = objective(result) if objective else None
            history.append({"round": index, "objective": value, "result": result})
            if value is not None and previous is not None and abs(previous - value) <= tolerance:
                stop_reason = "converged"
                break
            previous = value
            params = classical_step(params, result, index)
        return {
            "execution_mode": "hybrid_control_loop",
            "rounds": len(history),
            "stop_reason": stop_reason,
            "parameters": params,
            "history": history,
            "elapsed_seconds": round(monotonic() - started, 6),
            "energy": self.energy.report(),
            "quantum_provider": "caller-supplied adapter; not implied to be hardware",
        }

    def status(self) -> dict:
        with self._lock:
            pending = self._pending
        return {"policy": asdict(self.policy), "pending": pending,
                "cpu_workers": self.policy.max_workers,
                "gpu_initialized": self.gpu is not None,
                "energy": self.energy.report()}

    def close(self):
        self._closed = True
        self.cpu.close()
        if self.gpu is not None:
            self.gpu.close()
