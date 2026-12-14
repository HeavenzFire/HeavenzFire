"""Conservative, simulation-only drone safety primitives.

This module does not connect to flight controllers, arm motors, or issue commands.
It validates synthetic telemetry and proposed waypoints before a human review.
"""
from __future__ import annotations
from dataclasses import dataclass
from enum import Enum
from math import asin, cos, isfinite, radians, sin, sqrt
from typing import Sequence

class SafetyError(ValueError):
    """Input is invalid or violates a safety invariant."""

class FlightState(str, Enum):
    GROUNDED="grounded"; SIMULATED="simulated"; HOLD="hold"; RETURN_REVIEW="return_review"; ABORT_REVIEW="abort_review"

@dataclass(frozen=True)
class GeoPoint:
    lat: float
    lon: float
    def validate(self):
        if not (isfinite(self.lat) and isfinite(self.lon) and -90 <= self.lat <= 90 and -180 <= self.lon <= 180):
            raise SafetyError("coordinate outside WGS84 bounds")

def haversine_m(a,b):
    a.validate(); b.validate()
    p1,p2=radians(a.lat),radians(b.lat); dp=radians(b.lat-a.lat); dl=radians(b.lon-a.lon)
    h=sin(dp/2)**2+cos(p1)*cos(p2)*sin(dl/2)**2
    return 6371000*2*asin(min(1,sqrt(h)))

@dataclass(frozen=True)
class CircleFence:
    center: GeoPoint
    radius_m: float
    def contains(self,p):
        self.center.validate(); p.validate()
        if not isfinite(self.radius_m) or self.radius_m<=0: raise SafetyError("geofence radius must be finite and positive")
        return haversine_m(self.center,p)<=self.radius_m

@dataclass(frozen=True)
class PolygonFence:
    vertices: tuple[GeoPoint,...]
    def contains(self,p):
        p.validate()
        if len(self.vertices)<3: raise SafetyError("polygon geofence requires at least 3 vertices")
        for v in self.vertices: v.validate()
        x,y=p.lon,p.lat; inside=False
        for i,a in enumerate(self.vertices):
            b=self.vertices[(i+1)%len(self.vertices)]; ax,ay,bx,by=a.lon,a.lat,b.lon,b.lat
            cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax)
            if abs(cross)<1e-12 and min(ax,bx)-1e-12<=x<=max(ax,bx)+1e-12 and min(ay,by)-1e-12<=y<=max(ay,by)+1e-12: return True
            if (ay>y)!=(by>y) and x<(bx-ax)*(y-ay)/(by-ay)+ax: inside=not inside
        return inside

@dataclass(frozen=True)
class TelemetrySample:
    timestamp_s: float
    position: GeoPoint
    altitude_agl_m: float
    speed_mps: float
    battery_pct: float
    state: FlightState=FlightState.SIMULATED
    def validate(self):
        self.position.validate(); vals=(self.timestamp_s,self.altitude_agl_m,self.speed_mps,self.battery_pct)
        if any(not isfinite(v) for v in vals): raise SafetyError("telemetry values must be finite")
        if self.timestamp_s<0 or self.altitude_agl_m<0 or self.speed_mps<0: raise SafetyError("timestamp, altitude and speed must be non-negative")
        if not 0<=self.battery_pct<=100: raise SafetyError("battery percentage must be in [0, 100]")

class TelemetryMonitor:
    """Validates ordering and limits; never persists raw coordinates."""
    def __init__(self,max_altitude_agl_m=120.0,max_speed_mps=15.0,low_battery_pct=20.0,stale_after_s=3.0):
        if not all(isfinite(v) and v>0 for v in (max_altitude_agl_m,max_speed_mps,low_battery_pct,stale_after_s)):
            raise SafetyError("monitor limits must be finite and positive")
        self.max_altitude_agl_m=max_altitude_agl_m; self.max_speed_mps=max_speed_mps
        self.low_battery_pct=low_battery_pct; self.stale_after_s=stale_after_s; self._last_timestamp=None
    def ingest(self,sample,now_s=None):
        sample.validate()
        if self._last_timestamp is not None and sample.timestamp_s<=self._last_timestamp: raise SafetyError("telemetry timestamp must increase strictly")
        self._last_timestamp=sample.timestamp_s
        if now_s is not None and (not isfinite(now_s) or now_s<sample.timestamp_s or now_s-sample.timestamp_s>self.stale_after_s): return FlightState.HOLD
        if sample.altitude_agl_m>self.max_altitude_agl_m or sample.speed_mps>self.max_speed_mps: return FlightState.HOLD
        if sample.battery_pct<=self.low_battery_pct: return FlightState.RETURN_REVIEW
        return FlightState.SIMULATED
    @staticmethod
    def privacy_record(sample):
        sample.validate()
        return {"timestamp_s":sample.timestamp_s,"altitude_agl_m":sample.altitude_agl_m,"speed_mps":sample.speed_mps,
                "battery_pct":sample.battery_pct,"state":sample.state.value,"position":"REDACTED"}

@dataclass(frozen=True)
class Waypoint:
    position: GeoPoint
    altitude_agl_m: float
    speed_mps: float

@dataclass(frozen=True)
class MissionPolicy:
    max_altitude_agl_m: float=120.0
    max_speed_mps: float=15.0
    min_battery_reserve_pct: float=25.0
    purpose: str="survey"
    def validate(self):
        if self.purpose not in {"survey","inspection","agriculture","search_and_rescue","training"}: raise SafetyError("mission purpose is not in the permitted benign-use set")
        if not all(isfinite(v) and v>0 for v in (self.max_altitude_agl_m,self.max_speed_mps)): raise SafetyError("mission limits must be finite and positive")
        if not isfinite(self.min_battery_reserve_pct) or not 0<self.min_battery_reserve_pct<=100: raise SafetyError("battery reserve must be finite and in (0, 100]")

def validate_mission(waypoints:Sequence[Waypoint],fence,policy:MissionPolicy,*,simulated_battery_pct:float):
    policy.validate()
    if not waypoints: raise SafetyError("mission must contain at least one waypoint")
    if not isfinite(simulated_battery_pct) or not 0<=simulated_battery_pct<=100: raise SafetyError("battery percentage must be finite and in [0, 100]")
    if simulated_battery_pct<policy.min_battery_reserve_pct: raise SafetyError("battery reserve below mission minimum")
    for i,w in enumerate(waypoints):
        w.position.validate()
        if not isfinite(w.altitude_agl_m) or not 0<=w.altitude_agl_m<=policy.max_altitude_agl_m: raise SafetyError(f"waypoint {i}: altitude outside configured AGL limit")
        if not isfinite(w.speed_mps) or not 0<=w.speed_mps<=policy.max_speed_mps: raise SafetyError(f"waypoint {i}: speed outside configured limit")
        if not fence.contains(w.position): raise SafetyError(f"waypoint {i}: outside geofence")
    return ["SIMULATION_ONLY","HUMAN_REVIEW_REQUIRED","NO_FLIGHT_COMMANDS_ISSUED"]
