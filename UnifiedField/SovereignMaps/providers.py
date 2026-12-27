"""Explicit request URL builders; callers own network I/O and provider policy."""
from dataclasses import dataclass
from urllib.parse import urlencode,quote
from .core import validate_provider_url
from .privacy import require_location
@dataclass(frozen=True)
class Geocoder:
    base_url:str
    user_agent:str
    provider:str="nominatim-compatible"
    def validate(self):
        validate_provider_url(self.base_url)
        if not self.user_agent.strip() or len(self.user_agent)>200: raise ValueError("Descriptive bounded User-Agent required.")
@dataclass(frozen=True)
class Router:
    base_url:str
    provider:str="osrm-compatible"
    def validate(self): validate_provider_url(self.base_url)
def geocode_url(geocoder:Geocoder,query:str,consent):
    require_location(consent); geocoder.validate()
    if not query.strip() or len(query)>500: raise ValueError("Query must contain 1..500 characters.")
    return geocoder.base_url.rstrip("/")+"/search?"+urlencode({"q":query,"format":"jsonv2","limit":"5"})
def route_url(router:Router,coordinates:list[tuple[float,float]],consent):
    require_location(consent); router.validate()
    if not 2<=len(coordinates)<=50: raise ValueError("Route requires 2..50 waypoints.")
    pairs=[]
    for lon,lat in coordinates:
        if not -180<=lon<=180 or not -90<=lat<=90: raise ValueError("Waypoint out of range.")
        pairs.append(f"{lon:.6f},{lat:.6f}")
    return router.base_url.rstrip("/")+"/route/v1/driving/"+quote(";".join(pairs),safe=";,")+"?"+urlencode({"overview":"full","geometries":"geojson","steps":"true"})
