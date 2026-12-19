"""Orchestration boundary. Rendering/model internals remain explicit STUBs."""
from pathlib import Path
from .channels import Channel, ChannelRegistry, FlipController
from .consent import VoiceConsent
from .provenance import ProvenanceLedger
from .gates import production_gate
from .ternary import Gate

class RendererStub:
    STATUS = 0  # SPECIFIED / STUB; not a lifelike renderer
    def render(self, *_args, **_kwargs):
        raise NotImplementedError("STUB: renderer is not implemented; flips never call render")

class SovereignAvatarEngine:
    def __init__(self, package_paths: dict[Channel, Path], ledger_path: Path):
        self.registry = ChannelRegistry()
        self.ledger = ProvenanceLedger(ledger_path)
        self.consent = VoiceConsent()
        self.flips = FlipController(self.registry, self.ledger, self.consent)
        self.renderer = RendererStub()
        for channel, path in package_paths.items():
            self.registry.register_persisted(channel, path)
        self.ledger.append({"action": "engine_initialized", "channels": sorted(c.value for c in package_paths),
                            "production_blocked": True, "owner": "Zachary Dakota Hulse"})

    def flip(self, target: Channel, *, at_sentence_boundary: bool = False):
        # No daily-limit/quota check, platform API, generator, sculptor, rig builder, or renderer call.
        return self.flips.flip(target, at_sentence_boundary=at_sentence_boundary)

    def production_status(self, component_gates, *, owner_go: bool = False, clearances: int = 0) -> Gate:
        return production_gate(component_gates, owner_go=owner_go, clearances=clearances, branch_config=True)
