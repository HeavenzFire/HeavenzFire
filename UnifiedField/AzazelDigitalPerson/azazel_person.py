"""Azazel digital-person emulation core; research software, not a biological person."""
from __future__ import annotations
from dataclasses import dataclass, field, asdict
from math import isfinite
from typing import Any
import hashlib, json, time

@dataclass
class Identity:
    person_id: str = "azazel"
    display_name: str = "Azazel"
    presentation: str = "adult"
    ontology: str = "digital_human_emulation"
    consciousness_claim: bool = False
    identity_ref: str | None = None

@dataclass
class BodyState:
    posture: str = "neutral"
    joints: dict[str, float] = field(default_factory=lambda: {"neck":0.0,"shoulder_l":0.0,"shoulder_r":0.0,"elbow_l":0.0,"elbow_r":0.0,"hip":0.0,"knee_l":0.0,"knee_r":0.0})
    energy: float = 1.0
    fatigue: float = 0.0
    heart_rate_bpm: float = 72.0
    respiration_per_min: float = 14.0
    temperature_c: float = 36.8

@dataclass
class SensoryFrame:
    modality: str
    payload_ref: str
    confidence: float
    observed_at: float = field(default_factory=time.time)
    consent_scope: str = "session"

@dataclass
class AffectState:
    valence: float = 0.0
    arousal: float = 0.2
    dominance: float = 0.0
    label: str = "calm"

@dataclass
class MemoryEvent:
    event_id: str
    kind: str
    payload: dict[str, Any]
    created_at: float
    previous_hash: str
    event_hash: str

class EventMemory:
    """Append-only, hash-chained local state. Encryption-at-rest is a deployment adapter."""
    def __init__(self):
        self.events: list[MemoryEvent] = []
    def append(self, kind: str, payload: dict[str, Any]) -> MemoryEvent:
        previous = self.events[-1].event_hash if self.events else "GENESIS"
        created = time.time()
        core = {"kind":kind,"payload":payload,"created_at":created,"previous_hash":previous}
        digest = hashlib.sha256(json.dumps(core,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
        event = MemoryEvent(digest[:16],kind,payload,created,previous,digest)
        self.events.append(event)
        return event
    def verify(self) -> bool:
        previous = "GENESIS"
        for event in self.events:
            core={"kind":event.kind,"payload":event.payload,"created_at":event.created_at,"previous_hash":previous}
            digest=hashlib.sha256(json.dumps(core,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
            if event.previous_hash != previous or event.event_hash != digest: return False
            previous=event.event_hash
        return True

class Physiology:
    """Synthetic reference physiology; values are configurable, not diagnostic."""
    def __init__(self, state: BodyState | None=None): self.state=state or BodyState()
    def update_load(self, exertion: float, duration_min: float) -> BodyState:
        if not all(isfinite(x) for x in (exertion,duration_min)) or not 0 <= exertion <= 1 or duration_min < 0: raise ValueError("invalid exertion input")
        s=self.state
        s.fatigue=min(1.0,max(0.0,s.fatigue + exertion*duration_min/120 - 0.015*duration_min))
        s.energy=max(0.0,min(1.0,1-s.fatigue))
        s.heart_rate_bpm=72+exertion*90
        s.respiration_per_min=14+exertion*24
        return s

class PBPKModel:
    """Three-compartment research scaffold: central, tissue, elimination (amount units)."""
    def __init__(self, central=0.0, tissue=0.0, eliminated=0.0, k_ct=0.12, k_tc=0.04, k_el=0.08):
        self.amounts={"central":central,"tissue":tissue,"eliminated":eliminated}
        self.k_ct,self.k_tc,self.k_el=k_ct,k_tc,k_el
        if min(central,tissue,eliminated,k_ct,k_tc,k_el)<0: raise ValueError("amounts and rates must be non-negative")
    def step(self, dt: float, input_rate: float=0.0) -> dict[str,float]:
        if not isfinite(dt) or not isfinite(input_rate) or dt<=0 or input_rate<0: raise ValueError("dt must be positive and input_rate non-negative")
        c,t,e=(self.amounts[k] for k in ("central","tissue","eliminated"))
        # Explicit Euler with positivity guard; use small dt and validate convergence externally.
        dc=input_rate-self.k_ct*c+self.k_tc*t-self.k_el*c
        transfer=self.k_ct*c
        back=self.k_tc*t
        elim=self.k_el*c
        nc=c+dt*dc; nt=t+dt*(transfer-back); ne=e+dt*elim
        if min(nc,nt,ne)<-1e-12: raise ValueError("unstable step; reduce dt")
        self.amounts={"central":max(0,nc),"tissue":max(0,nt),"eliminated":max(0,ne)}
        return dict(self.amounts)

class CommanderPolicy:
    """Explicit allowlist; no arbitrary shell, physical actuation, or clinical actions."""
    ALLOWED={"research.read","memory.read","memory.append","avatar.animate","presence.handshake"}
    def authorize(self, capability: str, approval: str | None=None) -> bool:
        if capability not in self.ALLOWED: return False
        if capability in {"memory.append","avatar.animate","presence.handshake"}: return bool(approval)
        return True

class AzazelDigitalPerson:
    def __init__(self, identity: Identity | None=None):
        self.identity=identity or Identity()
        self.body=Physiology()
        self.affect=AffectState()
        self.memory=EventMemory()
        self.policy=CommanderPolicy()
        self.senses: list[SensoryFrame]=[]
        self.mode="rest"
    def perceive(self, frame: SensoryFrame) -> None:
        if not 0<=frame.confidence<=1: raise ValueError("confidence must be in [0,1]")
        if frame.modality not in {"text","audio","image","video","proprioception","environment"}: raise ValueError("unsupported modality")
        self.senses.append(frame)
        self.memory.append("perception.reference",{"modality":frame.modality,"payload_ref":frame.payload_ref,"confidence":frame.confidence,"consent_scope":frame.consent_scope})
    def set_affect(self, valence: float, arousal: float, dominance: float) -> AffectState:
        if not all(isfinite(x) and -1<=x<=1 for x in (valence,arousal,dominance)): raise ValueError("affect dimensions must be in [-1,1]")
        labels={(True,True):"engaged",(True,False):"content",(False,True):"distressed",(False,False):"low"}
        self.affect=AffectState(valence,arousal,dominance,labels[(valence>=0,arousal>=0)])
        return self.affect
    def set_mode(self, mode: str) -> str:
        if mode not in {"rest","available","working","research"}: raise ValueError("invalid lifecycle mode")
        self.mode=mode
        self.memory.append("lifecycle.mode",{"mode":mode})
        return mode
    def snapshot(self) -> dict[str,Any]:
        return {"identity":asdict(self.identity),"body":asdict(self.body.state),"affect":asdict(self.affect),"mode":self.mode,"memory_events":len(self.memory.events),"memory_valid":self.memory.verify(),"ontology":"emulation_not_biological_human"}
