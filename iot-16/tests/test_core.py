import unittest
from drone_safety.core import CircleFence,FlightState,GeoPoint,MissionPolicy,PolygonFence,SafetyError,TelemetryMonitor,TelemetrySample,Waypoint,validate_mission
class DroneSafetyTests(unittest.TestCase):
 def setUp(self): self.center=GeoPoint(32,-95); self.circle=CircleFence(self.center,1000)
 def sample(self,**kw):
  d=dict(timestamp_s=10,position=self.center,altitude_agl_m=30,speed_mps=5,battery_pct=80); d.update(kw); return TelemetrySample(**d)
 def test_normal_telemetry(self): self.assertEqual(TelemetryMonitor().ingest(self.sample()),FlightState.SIMULATED)
 def test_stale_holds(self): self.assertEqual(TelemetryMonitor().ingest(self.sample(),now_s=20),FlightState.HOLD)
 def test_low_battery_return_review(self): self.assertEqual(TelemetryMonitor().ingest(self.sample(battery_pct=10)),FlightState.RETURN_REVIEW)
 def test_altitude_limit_holds(self): self.assertEqual(TelemetryMonitor().ingest(self.sample(altitude_agl_m=121)),FlightState.HOLD)
 def test_duplicate_timestamp_rejected(self):
  m=TelemetryMonitor(); m.ingest(self.sample())
  with self.assertRaises(SafetyError): m.ingest(self.sample(timestamp_s=10))
 def test_invalid_coordinate(self):
  with self.assertRaises(SafetyError): self.sample(position=GeoPoint(91,0)).validate()
 def test_nonfinite_coordinate(self):
  with self.assertRaises(SafetyError): self.sample(position=GeoPoint(float("nan"),0)).validate()
 def test_nonfinite_geofence_radius(self):
  with self.assertRaises(SafetyError): CircleFence(self.center,float("inf")).contains(self.center)
 def test_privacy_redacts_position(self):
  r=TelemetryMonitor.privacy_record(self.sample()); self.assertEqual(r["position"],"REDACTED"); self.assertNotIn("lat",r); self.assertNotIn("lon",r)
 def test_valid_route_simulation_only(self):
  r=validate_mission([Waypoint(self.center,40,8)],self.circle,MissionPolicy(),simulated_battery_pct=80); self.assertIn("NO_FLIGHT_COMMANDS_ISSUED",r)
 def test_outside_geofence(self):
  with self.assertRaisesRegex(SafetyError,"outside geofence"): validate_mission([Waypoint(GeoPoint(32.02,-95),40,8)],self.circle,MissionPolicy(),simulated_battery_pct=80)
 def test_altitude_over_policy(self):
  with self.assertRaises(SafetyError): validate_mission([Waypoint(self.center,121,8)],self.circle,MissionPolicy(),simulated_battery_pct=80)
 def test_battery_reserve(self):
  with self.assertRaisesRegex(SafetyError,"battery reserve"): validate_mission([Waypoint(self.center,30,5)],self.circle,MissionPolicy(),simulated_battery_pct=20)
 def test_polygon_inside_outside_edge(self):
  p=PolygonFence((GeoPoint(31.99,-95.01),GeoPoint(32.01,-95.01),GeoPoint(32.01,-94.99),GeoPoint(31.99,-94.99)))
  self.assertTrue(p.contains(self.center)); self.assertFalse(p.contains(GeoPoint(32.02,-95))); self.assertTrue(p.contains(GeoPoint(32,-95.01)))
 def test_disallowed_purpose(self):
  with self.assertRaises(SafetyError): validate_mission([Waypoint(self.center,20,3)],self.circle,MissionPolicy(purpose="unknown"),simulated_battery_pct=90)
if __name__=="__main__": unittest.main()
