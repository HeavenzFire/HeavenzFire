import unittest
from UnifiedField.SovereignMaps.core import BoundingBox,Tile,TileProvider,build_offline_pack,enumerate_tiles,tile_for_coordinate,validate_provider_url
from UnifiedField.SovereignMaps.privacy import LocationConsent,LocationPrivacyError,redact_location
from UnifiedField.SovereignMaps.providers import Geocoder,Router,geocode_url,route_url

class TileTests(unittest.TestCase):
    def test_xyz(self):
        self.assertEqual(tile_for_coordinate(0,0,0),Tile(0,0,0))
        self.assertEqual(tile_for_coordinate(0,0,1),Tile(1,1,1))
        self.assertEqual(tile_for_coordinate(85.05112878,-180,4),Tile(4,0,0))
        self.assertEqual(tile_for_coordinate(-85.05112878,180,4),Tile(4,15,15))
    def test_invalid_coordinate(self):
        for args in [(91,0,2),(0,181,2),(float("nan"),0,2),(0,0,25)]:
            with self.assertRaises(ValueError): tile_for_coordinate(*args)
    def test_enumeration_budget_and_antimeridian(self):
        self.assertTrue(enumerate_tiles(BoundingBox(-1,-1,1,1),2,3,max_tiles=100))
        with self.assertRaises(ValueError): enumerate_tiles(BoundingBox(-180,-80,180,80),0,8,max_tiles=5)
        with self.assertRaises(ValueError): enumerate_tiles(BoundingBox(170,-10,-170,10),2,3)
class ProviderTests(unittest.TestCase):
    def test_url_transport_policy(self):
        validate_provider_url("https://tiles.example/{z}/{x}/{y}.png")
        validate_provider_url("http://127.0.0.1:8080/{z}/{x}/{y}.png")
        for u in ["http://tiles.example/{z}/{x}/{y}","https://u:p@tiles.example/x","file:///tmp/x"]:
            with self.assertRaises(ValueError): validate_provider_url(u)
    def test_geocoder_consent_and_user_agent(self):
        g=Geocoder("https://geo.example","HeavenzFire Maps/0.1 local")
        with self.assertRaises(LocationPrivacyError): geocode_url(g,"Hawkins",None)
        c=LocationConsent.grant("user initiated search")
        self.assertIn("Hawkins",geocode_url(g,"Hawkins",c))
        with self.assertRaises(ValueError): geocode_url(Geocoder("https://geo.example",""),"x",c)
    def test_route_consent_and_bounds(self):
        r=Router("https://route.example"); c=LocationConsent.grant("user requested route")
        with self.assertRaises(LocationPrivacyError): route_url(r,[(-95,32),(-94,33)],None)
        self.assertIn("/route/v1/driving/",route_url(r,[(-95,32),(-94,33)],c))
        with self.assertRaises(ValueError): route_url(r,[(-95,32)],c)
    def test_revoke_and_redact(self):
        c=LocationConsent.grant("test"); c.revoke()
        with self.assertRaises(LocationPrivacyError): c.require()
        self.assertEqual(redact_location(32.5,-94.7)["latitude"],"32.5")
        with self.assertRaises(ValueError): redact_location(91,0)
class OfflineTests(unittest.TestCase):
    def setUp(self): self.p=TileProvider("local","https://tiles.example/{z}/{x}/{y}.png","© OpenStreetMap contributors","ODbL-1.0",max_zoom=5)
    def test_encrypted_pack_provenance(self):
        seen=[]
        blob,m=build_offline_pack(self.p,[Tile(1,0,0)],lambda u:(seen.append(u) or b"synthetic"),lambda b:b"TEST-AEAD-NOT-PRODUCTION"+b,created_utc="2026-12-14T00:00:00Z")
        self.assertTrue(blob.startswith(b"HFMP1")); self.assertEqual(m.license,"ODbL-1.0"); self.assertIn("tiles.example",seen[0]); self.assertEqual(len(m.content_sha256),64)
    def test_plaintext_or_bad_tiles_rejected(self):
        with self.assertRaises(ValueError): build_offline_pack(self.p,[Tile(1,0,0)],lambda _:b"x",lambda _:b"",created_utc="now")
        with self.assertRaises(ValueError): build_offline_pack(self.p,[Tile(6,0,0)],lambda _:b"x",lambda b:b"0"*32,created_utc="now")
        with self.assertRaises(ValueError): build_offline_pack(self.p,[Tile(2,4,0)],lambda _:b"x",lambda b:b"0"*32,created_utc="now")
    def test_pack_size_limit_and_metadata(self):
        with self.assertRaises(ValueError): build_offline_pack(self.p,[Tile(1,0,0)],lambda _:b"x"*20,lambda b:b"0"*32,created_utc="now",max_bytes=10)
        with self.assertRaises(ValueError): TileProvider("local","https://tiles.example/{z}/{x}/{y}","","").validate()
if __name__=="__main__": unittest.main()
