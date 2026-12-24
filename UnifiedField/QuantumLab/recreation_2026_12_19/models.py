"""Deterministic numerical models. Models, not physical proofs."""
from __future__ import annotations
from dataclasses import asdict, dataclass
import hashlib, json, math
from typing import Iterable

def _finite(name, value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name} must be finite")
    return float(value)

def tunneling_transmission(*, mass, barrier_height, particle_energy, width, hbar=1.0):
    """Rectangular-barrier WKB arithmetic; caller-defined consistent units."""
    mass=_finite("mass",mass); barrier_height=_finite("barrier_height",barrier_height)
    particle_energy=_finite("particle_energy",particle_energy); width=_finite("width",width); hbar=_finite("hbar",hbar)
    if mass<=0 or hbar<=0 or width<0 or barrier_height<=particle_energy:
        raise ValueError("require mass>0, hbar>0, width>=0 and barrier_height>particle_energy")
    kappa=math.sqrt(2*mass*(barrier_height-particle_energy))/hbar
    exponent=-2*kappa*width
    return {"model":"rectangular-barrier-wkb","units":"caller-defined; fixtures use normalized units",
            "mass":mass,"barrier_height":barrier_height,"particle_energy":particle_energy,
            "width":width,"hbar":hbar,"kappa":kappa,"exponent":exponent,
            "transmission":math.exp(exponent),
            "physical_realizability":"unproven; no calibrated inputs or experiment"}

@dataclass(frozen=True)
class HeavyPixelParameters:
    width:int=16
    height:int=16
    base_intensity:float=0.5
    spatial_frequency_x:float=3.0
    spatial_frequency_y:float=5.0
    phase_offset:float=0.0
    phase_weight:float=0.25
    quantization_levels:int=256

def heavy_pixel_field(params=HeavyPixelParameters()):
    if not (1<=params.width<=512 and 1<=params.height<=512): raise ValueError("dimensions must be 1..512")
    if not (2<=params.quantization_levels<=65536): raise ValueError("quantization_levels must be 2..65536")
    for n in ("base_intensity","spatial_frequency_x","spatial_frequency_y","phase_offset","phase_weight"):
        _finite(n,getattr(params,n))
    if not 0<=params.base_intensity<=1 or params.phase_weight<0: raise ValueError("invalid intensity or phase weight")
    pixels=[]
    for y in range(params.height):
        for x in range(params.width):
            u=x/max(1,params.width-1); v=y/max(1,params.height-1)
            phase=2*math.pi*(params.spatial_frequency_x*u+params.spatial_frequency_y*v)+params.phase_offset
            intensity=min(1.0,max(0.0,params.base_intensity+params.phase_weight*math.sin(phase)))
            pixels.append({"x":x,"y":y,"intensity":intensity,
                           "quantized":round(intensity*(params.quantization_levels-1)),
                           "phase_radians":phase,"weight":1+params.phase_weight*math.cos(phase)})
    raw=json.dumps(pixels,sort_keys=True,separators=(",",":")).encode()
    return {"model":"heavy-pixel-synthetic-lattice-v1","parameters":asdict(params),
            "pixel_count":len(pixels),"pixels":pixels,"sha256":hashlib.sha256(raw).hexdigest(),
            "empirical_status":"synthetic; no sensor/image measurements"}

@dataclass(frozen=True)
class UHA01Parameters:
    amplitude:float=1.0
    fundamental_hz:float=1.0
    second_harmonic_ratio:float=0.25
    phase_radians:float=0.0
    sample_rate_hz:int=64
    duration_seconds:float=1.0
    offset:float=0.0

def uha01_harmonic(params=UHA01Parameters()):
    for n in ("amplitude","fundamental_hz","second_harmonic_ratio","phase_radians","duration_seconds","offset"):
        _finite(n,getattr(params,n))
    if not 2<=params.sample_rate_hz<=100000 or params.duration_seconds<=0: raise ValueError("invalid sample rate or duration")
    if params.fundamental_hz<0 or params.second_harmonic_ratio<0: raise ValueError("frequency and harmonic ratio must be non-negative")
    count=round(params.sample_rate_hz*params.duration_seconds); samples=[]
    for i in range(count):
        t=i/params.sample_rate_hz; theta=2*math.pi*params.fundamental_hz*t+params.phase_radians
        value=params.offset+params.amplitude*(math.sin(theta)+params.second_harmonic_ratio*math.sin(2*theta))
        samples.append({"t_seconds":t,"value":value})
    raw=json.dumps(samples,sort_keys=True,separators=(",",":")).encode()
    return {"model":"UHA-01-harmonic-synthetic-v1","parameters":asdict(params),
            "sample_count":len(samples),"samples":samples,"sha256":hashlib.sha256(raw).hexdigest(),
            "parameter_status":"illustrative defaults; canonical constants not recovered",
            "empirical_status":"0 measured samples; synthetic output only"}

def gyroid_field(x,y,z):
    x,y,z=(_finite("coordinate",q) for q in (x,y,z))
    if any(q<0 or q>1 for q in (x,y,z)): raise ValueError("coordinates must be normalized to [0,1]")
    x,y,z=(2*math.pi*q for q in (x,y,z))
    return math.sin(x)*math.cos(y)+math.sin(y)*math.cos(z)+math.sin(z)*math.cos(x)

def gyroid_topology(*, resolution=16, iso_levels=(-0.5,0.0,0.5)):
    if isinstance(resolution,bool) or not isinstance(resolution,int) or not 2<=resolution<=64:
        raise ValueError("resolution must be integer 2..64")
    levels=tuple(_finite("iso_level",q) for q in iso_levels)
    if not levels or len(levels)>16: raise ValueError("provide 1..16 iso levels")
    result=[]
    for level in levels:
        pos=neg=surface=0
        for ix in range(resolution):
            for iy in range(resolution):
                for iz in range(resolution):
                    value=gyroid_field(ix/resolution,iy/resolution,iz/resolution)-level
                    if abs(value)<=1e-12: surface+=1
                    elif value>0: pos+=1
                    else: neg+=1
        result.append({"iso_level":level,"positive_voxels":pos,"negative_voxels":neg,
                       "near_surface_voxels":surface,"total_voxels":resolution**3})
    return {"model":"classical-gyroid-voxel-scan-v1","resolution":resolution,
            "domain":"periodic normalized unit cube","levels":result,
            "topology_status":"voxel sign counts only; no homology, connectivity, or physical topology proof",
            "empirical_status":"0 measured physical observations"}
