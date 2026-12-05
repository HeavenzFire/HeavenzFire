import unittest
from abundance_engine.allocator import allocate, run_supply_sweep

class AllocationTests(unittest.TestCase):
    def setUp(self):
        self.recipients = [{"name":"a","demand":10.0,"weight":1.0},
                           {"name":"b","demand":20.0,"weight":2.0},
                           {"name":"c","demand":30.0,"weight":1.0}]

    def test_supply_conservation_and_demand_caps(self):
        r = allocate(25.0, self.recipients)
        self.assertAlmostEqual(r["total_allocated"] + r["unused_supply"], 25.0)
        self.assertAlmostEqual(r["total_allocated"] + r["total_unmet"], 60.0)
        for row in r["recipients"]:
            self.assertGreaterEqual(row["allocated"], 0.0)
            self.assertLessEqual(row["allocated"], row["demand"])

    def test_weighted_water_filling_respects_saturation(self):
        r = allocate(12.0, [{"name":"small","demand":2.0,"weight":1.0},
                            {"name":"large","demand":100.0,"weight":2.0}])
        rows = {x["name"]:x for x in r["recipients"]}
        self.assertAlmostEqual(rows["small"]["allocated"], 2.0)
        self.assertAlmostEqual(rows["large"]["allocated"], 10.0)

    def test_recipient_order_does_not_change_allocations(self):
        a = {x["name"]:x["allocated"] for x in allocate(18.0,self.recipients)["recipients"]}
        b = {x["name"]:x["allocated"] for x in allocate(18.0,list(reversed(self.recipients)))["recipients"]}
        self.assertEqual(a,b)

    def test_more_supply_never_reduces_allocations(self):
        low = {x["name"]:x["allocated"] for x in allocate(15.0,self.recipients)["recipients"]}
        high = allocate(35.0,self.recipients)
        for row in high["recipients"]:
            self.assertGreaterEqual(row["allocated"] + 1e-12, low[row["name"]])

    def test_surplus_is_reported_not_created(self):
        r = allocate(100.0,self.recipients)
        self.assertAlmostEqual(r["total_allocated"],60.0)
        self.assertAlmostEqual(r["unused_supply"],40.0)
        self.assertAlmostEqual(r["total_unmet"],0.0)

    def test_invalid_inputs_fail_closed(self):
        for supply in (-1,float("nan"),True):
            with self.subTest(supply=supply), self.assertRaises((TypeError,ValueError)):
                allocate(supply,self.recipients)
        with self.assertRaises(ValueError):
            allocate(10,[{"name":"x","demand":1,"weight":0}])
        with self.assertRaises(ValueError):
            allocate(10,[{"name":"x","demand":1},{"name":"x","demand":2}])

    def test_supply_sweep_is_monotonic_and_schema_stable(self):
        r = run_supply_sweep({"resource":"test units","supply":10,"supply_multipliers":[0.5,1,2],"recipients":self.recipients})
        self.assertEqual(r["schema"],"heavenzfire.abundance-engine.result.v1")
        coverage = [x["coverage_fraction"] for x in r["results"]]
        self.assertEqual(coverage,sorted(coverage))

    def test_supply_equal_to_total_demand_fully_satisfies_all_recipients(self):
        r = allocate(150.0, [
            {"name":"community-a","demand":60.0,"weight":1.0},
            {"name":"community-b","demand":40.0,"weight":1.0},
            {"name":"clinic","demand":30.0,"weight":1.5},
            {"name":"school","demand":20.0,"weight":1.0},
        ])
        self.assertAlmostEqual(r["total_allocated"], 150.0)
        self.assertAlmostEqual(r["total_unmet"], 0.0)
        self.assertAlmostEqual(r["unused_supply"], 0.0)

    def test_empty_demand_is_handled(self):
        r = allocate(5,[{"name":"idle","demand":0}])
        self.assertEqual(r["total_allocated"],0)
        self.assertEqual(r["unused_supply"],5)

if __name__ == "__main__":
    unittest.main()
