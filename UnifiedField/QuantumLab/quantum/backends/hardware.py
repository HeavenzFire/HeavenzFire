"""Fail-closed hardware backend placeholder; no provider is configured."""
class HardwareBackend:
    name = "hardware"
    version = "unconfigured"

    def health(self) -> dict:
        return {"name": self.name, "status": "unavailable", "version": self.version,
                "execution_mode": "hardware",
                "reason": "No quantum hardware provider or credentials are configured."}

    def compile(self, circuit: dict) -> dict:
        raise RuntimeError("hardware backend unavailable: configure and verify a provider adapter first")

    def execute(self, compiled: dict, *, shots: int, seed: int) -> dict:
        raise RuntimeError("hardware backend unavailable: no hardware execution has occurred")
