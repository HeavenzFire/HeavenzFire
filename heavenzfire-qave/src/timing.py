"""Small monotonic timing helpers."""
from __future__ import annotations
import time

def timed(callable_, *args, **kwargs):
    start = time.perf_counter()
    value = callable_(*args, **kwargs)
    return value, time.perf_counter() - start
