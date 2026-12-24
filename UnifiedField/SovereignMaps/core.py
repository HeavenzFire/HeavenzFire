"""Provider-neutral XYZ tile math and bounded encrypted offline-pack preparation."""
from __future__ import annotations
from dataclasses import asdict, dataclass
import base64, hashlib, json, math
from typing import Callable, Iterable
from urllib.parse import urlsplit

@dataclass(frozen=True)
class Tile:
    z:int
    x:int
    y:int
    @property
    def path(self)->str: return f"{self.z}/{self.x}/{self.y}"

@dataclass(frozen=True)
class BoundingBox:
    west:float
    south:float
    east:float
    north:float
    def validate(self):
        if not all(math.isfinite(v) for v in (self.west,self.south,self.east,self.north)): raise ValueError("Bounding box coordinates must be finite.")
        if not (-180<=self.west<=180 and -180<=self.east<=180): raise ValueError("Longitude out of range.")
        if not (-85.05112878<=self.south<=85.05112878 and -85.05112878<=self.north<=85.05112878): raise ValueError("Latitude exceeds Web Mercator limit.")
        if self.south>self.north or self.west>self.east: raise ValueError("Invalid bounds; split antimeridian-crossing boxes explicitly.")

@dataclass(frozen=True)
class TileProvider:
    name:str
    url_template:str
    attribution:str
    license:str
    max_zoom:int=19
    min_zoom:int=0
    def validate(self):
        validate_provider_url(self.url_template)
        if not all(x.strip() for x in (self.name,self.attribution,self.license)): raise ValueError("Provider name, attribution, and license are required.")
        if not (0<=self.min_zoom<=self.max_zoom<=24): raise ValueError("Invalid provider zoom range.")

@dataclass(frozen=True)
class OfflinePackManifest:
    schema:str
    provider:str
    attribution:str
    license:str
    created_utc:str
    tiles:tuple[str,...]
    content_sha256:str
    def to_json(self): return json.dumps(asdict(self),sort_keys=True,separators=(",",":"))

def validate_provider_url(template:str,*,allow_loopback_http:bool=True):
    if not isinstance(template,str) or not template: raise ValueError("Provider URL is required.")
    value=template.replace("{z}","0").replace("{x}","0").replace("{y}","0").replace("{s}","a")
    p=urlsplit(value); host=(p.hostname or "").lower()
    local=allow_loopback_http and p.scheme=="http" and host in {"127.0.0.1","::1","localhost"}
    if p.scheme!="https" and not local: raise ValueError("Provider URLs must use HTTPS; HTTP is allowed only on loopback.")
    if not host or p.username or p.password or p.fragment: raise ValueError("Invalid provider URL or embedded credentials.")

def tile_for_coordinate(latitude:float,longitude:float,zoom:int)->Tile:
    if not all(math.isfinite(v) for v in (latitude,longitude)): raise ValueError("Coordinates must be finite.")
    if not -85.05112878<=latitude<=85.05112878 or not -180<=longitude<=180: raise ValueError("Coordinate out of Web Mercator bounds.")
    if not isinstance(zoom,int) or not 0<=zoom<=24: raise ValueError("Zoom must be an integer from 0 to 24.")
    n=1<<zoom; rad=math.radians(latitude)
    x=min(n-1,max(0,int((longitude+180)/360*n)))
    y=min(n-1,max(0,int((1-math.asinh(math.tan(rad))/math.pi)/2*n)))
    return Tile(zoom,x,y)

def enumerate_tiles(bounds:BoundingBox,min_zoom:int,max_zoom:int,*,max_tiles:int=5000)->tuple[Tile,...]:
    bounds.validate()
    if not (0<=min_zoom<=max_zoom<=24) or not isinstance(max_tiles,int) or max_tiles<1: raise ValueError("Invalid zoom or tile budget.")
    out=[]
    for z in range(min_zoom,max_zoom+1):
        nw=tile_for_coordinate(bounds.north,bounds.west,z); se=tile_for_coordinate(bounds.south,bounds.east,z)
        count=(se.x-nw.x+1)*(se.y-nw.y+1)
        if len(out)+count>max_tiles: raise ValueError(f"Offline pack exceeds max_tiles={max_tiles}.")
        out.extend(Tile(z,x,y) for x in range(nw.x,se.x+1) for y in range(nw.y,se.y+1))
    return tuple(out)

def build_offline_pack(provider:TileProvider,tiles:Iterable[Tile],fetch:Callable[[str],bytes],encrypt:Callable[[bytes],bytes],*,created_utc:str,max_bytes:int=100_000_000):
    """Build a bounded encrypted envelope; caller supplies audited AEAD and policy-compliant fetch."""
    provider.validate(); selected=tuple(tiles)
    if not selected or len(selected)>5000: raise ValueError("Pack must contain 1..5000 tiles.")
    payload={}; total=0
    for t in selected:
        if not (provider.min_zoom<=t.z<=provider.max_zoom): raise ValueError("Tile zoom outside provider limits.")
        n=1<<t.z
        if not (0<=t.x<n and 0<=t.y<n): raise ValueError("Tile outside its zoom grid.")
        url=provider.url_template.replace("{z}",str(t.z)).replace("{x}",str(t.x)).replace("{y}",str(t.y))
        data=fetch(url)
        if not isinstance(data,bytes) or not data: raise ValueError("Fetch must return non-empty bytes.")
        total+=len(data)
        if total>max_bytes: raise ValueError("Offline pack exceeds byte budget.")
        payload[t.path]=base64.b64encode(data).decode("ascii")
    canonical=json.dumps(payload,sort_keys=True,separators=(",",":")).encode()
    manifest=OfflinePackManifest("heavenzfire.maps.offline.v1",provider.name,provider.attribution,provider.license,created_utc,tuple(sorted(payload)),hashlib.sha256(canonical).hexdigest())
    plain=json.dumps({"manifest":json.loads(manifest.to_json()),"tiles":payload},sort_keys=True,separators=(",",":")).encode()
    cipher=encrypt(plain)
    if not isinstance(cipher,bytes) or len(cipher)<16: raise ValueError("Encryptor must return authenticated ciphertext bytes.")
    return b"HFMP1"+cipher,manifest
