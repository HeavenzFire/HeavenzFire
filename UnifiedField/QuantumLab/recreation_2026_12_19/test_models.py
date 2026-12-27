import math, unittest
from models import HeavyPixelParameters, UHA01Parameters, gyroid_field, gyroid_topology, heavy_pixel_field, tunneling_transmission, uha01_harmonic

class TunnelingArithmeticTests(unittest.TestCase):
    def test_case_1(self):
        self.assertAlmostEqual(tunneling_transmission(mass=.5,barrier_height=2,particle_energy=1,width=.5)["transmission"],math.exp(-1),places=14)
    def test_case_2(self):
        self.assertAlmostEqual(tunneling_transmission(mass=.5,barrier_height=5,particle_energy=1,width=.25)["transmission"],math.exp(-1),places=14)
    def test_case_3(self):
        self.assertAlmostEqual(tunneling_transmission(mass=.5,barrier_height=2,particle_energy=1,width=1)["transmission"],math.exp(-2),places=14)
    def test_case_4(self):
        self.assertAlmostEqual(tunneling_transmission(mass=.5,barrier_height=10,particle_energy=1,width=1/6)["transmission"],math.exp(-1),places=14)
    def test_reject_invalid_domain(self):
        with self.assertRaises(ValueError): tunneling_transmission(mass=1,barrier_height=1,particle_energy=1,width=1)

class HeavyPixelTests(unittest.TestCase):
    def test_shape_and_bounds(self):
        r=heavy_pixel_field()
        self.assertEqual(r["pixel_count"],256)
        self.assertTrue(all(0<=p["intensity"]<=1 and 0<=p["quantized"]<=255 for p in r["pixels"]))
    def test_deterministic_digest(self):
        p=HeavyPixelParameters(width=8,height=7,phase_offset=.125)
        self.assertEqual(heavy_pixel_field(p)["sha256"],heavy_pixel_field(p)["sha256"])

class HarmonicTests(unittest.TestCase):
    def test_sample_count_and_origin(self):
        r=uha01_harmonic(UHA01Parameters(sample_rate_hz=32,duration_seconds=1))
        self.assertEqual(r["sample_count"],32); self.assertAlmostEqual(r["samples"][0]["value"],0,places=14)
    def test_deterministic_digest(self):
        p=UHA01Parameters(amplitude=.75,fundamental_hz=2)
        self.assertEqual(uha01_harmonic(p)["sha256"],uha01_harmonic(p)["sha256"])

class GyroidTests(unittest.TestCase):
    def test_origin(self): self.assertAlmostEqual(gyroid_field(0,0,0),0,places=14)
    def test_voxel_counts(self):
        r=gyroid_topology(resolution=8,iso_levels=(-.25,0,.25))
        self.assertEqual(len(r["levels"]),3)
        for v in r["levels"]: self.assertEqual(v["positive_voxels"]+v["negative_voxels"]+v["near_surface_voxels"],8**3)
    def test_periodic_boundary(self):
        self.assertAlmostEqual(gyroid_field(0,.3,.7),gyroid_field(1,.3,.7),places=14)

if __name__=="__main__": unittest.main()
