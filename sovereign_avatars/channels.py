"""Persisted package registry and flip-only controller. No generation imports/calls exist here."""
from __future__ import annotations
from dataclasses import dataclass
from enum import Enum
import json
from pathlib import Path
from .packages import package_digest
from .ternary import Gate, aggregate_gate
from .gates import activation_gate

class Channel(str, Enum):
    STEVE = "steve"
    ARISTOTLE = "aristotle"

class FlipState(str, Enum):
    INACTIVE = "inactive"
    DEFERRED_BOUNDARY = "deferred_boundary"
    ACTIVE_PREVIEW = "active_preview"
    REJECTED = "rejected"

@dataclass(frozen=True)
class AvatarPackage:
    channel: Channel
    version: str
    package_hash: str
    manifest: dict
    path: Path
    gate: Gate

    @classmethod
    def load_persisted(cls, channel: Channel, path: Path) -> "AvatarPackage":
        path=Path(path); manifest_path=path/"manifest.json"; hash_path=path/"package.sha256"
        if not manifest_path.is_file() or not hash_path.is_file():
            raise ValueError("persisted package manifest/hash missing")
        manifest=json.loads(manifest_path.read_text(encoding="utf-8"))
        actual=package_digest(path); expected=hash_path.read_text(encoding="ascii").strip()
        if actual!=expected: raise ValueError("package hash mismatch")
        if manifest.get("channel")!=channel.value: raise ValueError("package channel mismatch")
        claims=manifest.get("claims",{})
        if claims.get("exact_face") or claims.get("exact_voice"):
            raise ValueError("exact face/voice claims are prohibited")
        tags={str(t).lower() for t in manifest.get("style_tags",[])}
        if tags.intersection({"cheese","cartoon","3d-animation","3d animation"}):
            raise ValueError("rejected style tag in manifest")
        components=manifest.get("components",{})
        if channel is Channel.STEVE and components.get("beard",{}).get("required",False):
            raise ValueError("Steve must remain clean-shaven")
        if channel is Channel.ARISTOTLE:
            for key in ("beard","clothing"):
                if not components.get(key,{}).get("required",False):
                    raise ValueError(f"Aristotle requires {key}")
        return cls(channel,manifest.get("version","unknown"),actual,manifest,path,
                   aggregate_gate(v.get("gate",0) for v in components.values()))

class ChannelRegistry:
    def __init__(self): self._paths: dict[Channel,Path]={}
    def register_persisted(self,channel:Channel,path:Path)->AvatarPackage:
        package=AvatarPackage.load_persisted(channel,path); self._paths[channel]=Path(path); return package
    def load_persisted(self,channel:Channel)->AvatarPackage:
        if channel not in self._paths: raise KeyError(f"channel not registered: {channel.value}")
        return AvatarPackage.load_persisted(channel,self._paths[channel])

class FlipController:
    def __init__(self,registry:ChannelRegistry,ledger,consent,session_state=None):
        self.registry,self.ledger,self.consent=registry,ledger,consent
        self.session_state=session_state if session_state is not None else {}
        self.active:Channel|None=None
        self.state=FlipState.INACTIVE
        self.history:list[dict]=[]

    def flip(self,target:Channel,*,at_sentence_boundary:bool=False)->AvatarPackage:
        if not at_sentence_boundary:
            self.state=FlipState.DEFERRED_BOUNDARY
            raise RuntimeError("mid-sentence flip deferred: request a sentence boundary")
        try:
            package=self.registry.load_persisted(target)
            provenance_ok=self.ledger.verify()
            gate=activation_gate([v.get("gate",0) for v in package.manifest["components"].values()],
                                 package_integrity=True,provenance_integrity=provenance_ok)
            if gate is Gate.BLOCK: raise PermissionError("activation gate -1; channel remains inactive")
            self.session_state.setdefault(target.value,{})
            self.consent.force_off_on_flip(target.value)
            self.active=target; self.state=FlipState.ACTIVE_PREVIEW
            event={"action":"flip","channel":target.value,"package_hash":package.package_hash,
                   "activation_gate":int(gate),"voice_enabled":False,"mode":"branch-preview"}
            self.ledger.append(event); self.history.append(event)
            return package
        except Exception as exc:
            self.state=FlipState.REJECTED
            event={"action":"flip_failed","channel":target.value,"reason":type(exc).__name__}
            self.ledger.append(event); self.history.append(event)
            raise
