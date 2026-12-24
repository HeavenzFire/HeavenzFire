import unittest

from simulation_time.clock import SimulationClock
from simulation_time.environment import NetworkProfile, SimulatedNetwork


class SimulatedNetworkTests(unittest.TestCase):
    def run_scenario(self, seed=73, count=500):
        clock = SimulationClock(max_events_per_advance=count + 10)
        received = []
        net = SimulatedNetwork(clock, seed=seed,
                               profile=NetworkProfile(0.002, 0.020, 0.07))
        net.register("node-b", received.append)
        for i in range(count):
            net.send("node-b", {"sequence": i, "body": "x" * 16})
        net.advance_by(1.0)
        return received, net.replay_digest(), net.trace, clock.now

    def run_scheduled_scenario(self):
        clock = SimulationClock(max_events_per_advance=1_000)
        received = []
        net = SimulatedNetwork(clock, seed=991,
                               profile=NetworkProfile(0, 0, 0))
        net.register("node-a", lambda payload: received.append(("a", payload["sequence"])))
        net.register("node-b", lambda payload: received.append(("b", payload["sequence"])))
        for i in range(100):
            endpoint = "node-a" if i % 2 == 0 else "node-b"
            net.schedule_send(86_400, endpoint, {"sequence": i})
        clock.advance_to(30 * 86_400)
        return received, net.replay_digest(), clock.now

    def test_seeded_runs_replay_identically(self):
        a = self.run_scenario()
        b = self.run_scenario()
        self.assertEqual(a, b)

    def test_different_seed_changes_outcome(self):
        a = self.run_scenario(seed=73)
        b = self.run_scenario(seed=74)
        self.assertNotEqual(a[1], b[1])

    def test_virtual_fast_forward_does_not_sleep(self):
        clock = SimulationClock()
        network = SimulatedNetwork(clock, seed=1, profile=NetworkProfile(0.5, 0.5, 0))
        got = []
        network.register("sink", got.append)
        network.send("sink", {"ok": True})
        self.assertEqual(clock.now, 0)
        self.assertEqual(network.advance_by(0.49), 0)
        self.assertEqual(got, [])
        self.assertEqual(network.advance_by(0.01), 1)
        self.assertEqual(got, [{"ok": True}])
        self.assertEqual(clock.now, 0.5)

    def test_scheduled_sends_span_virtual_days(self):
        clock = SimulationClock(max_events_per_advance=20)
        net = SimulatedNetwork(clock, seed=4, profile=NetworkProfile(0, 0, 0))
        got = []
        net.register("sink", got.append)
        net.schedule_send(86_400, "sink", {"day": 1})
        net.schedule_send(2 * 86_400, "sink", {"day": 2})
        clock.advance_to(30 * 86_400)
        self.assertEqual(got, [{"day": 1}, {"day": 2}])
        self.assertEqual(clock.now, 30 * 86_400)

    def test_scheduled_sends_replay_and_preserve_same_time_order(self):
        first = self.run_scheduled_scenario()
        second = self.run_scheduled_scenario()
        self.assertEqual(first, second)
        self.assertEqual([sequence for _, sequence in first[0]], list(range(100)))
        self.assertEqual(first[2], 30 * 86_400)

    def test_scheduled_send_rejects_invalid_time_and_payload(self):
        clock = SimulationClock()
        net = SimulatedNetwork(clock, seed=7)
        net.register("sink", lambda _: None)
        for at in (float("nan"), float("inf"), -1):
            with self.subTest(at=at), self.assertRaises(ValueError):
                net.schedule_send(at, "sink", {"ok": True})
        with self.assertRaises(TypeError):
            net.schedule_send(True, "sink", {"ok": True})
        with self.assertRaises(ValueError):
            net.schedule_send(1, "sink", {"bad": object()})

    def test_total_loss_delivers_nothing(self):
        clock = SimulationClock()
        net = SimulatedNetwork(clock, seed=9, profile=NetworkProfile(0, 0, 1))
        got = []
        net.register("sink", got.append)
        for i in range(100):
            net.send("sink", {"i": i})
        net.advance_by(10)
        self.assertEqual(got, [])
        self.assertEqual(sum(1 for r in net.trace if r["kind"] == "send" and r["dropped"]), 100)

    def test_rejects_invalid_profiles_and_seeds(self):
        clock = SimulationClock()
        for values in ((-1, 1, 0), (2, 1, 0), (0, 1, 1.1), (10 ** 400, 10 ** 400, 0)):
            with self.subTest(values=values), self.assertRaises(ValueError):
                NetworkProfile(*values)
        with self.assertRaises(TypeError):
            SimulatedNetwork(clock, seed=True)

    def test_rejects_unknown_destination_and_non_json_payload(self):
        clock = SimulationClock()
        net = SimulatedNetwork(clock, seed=5)
        net.register("sink", lambda _: None)
        with self.assertRaises(ValueError):
            net.send("missing", {"x": 1})
        with self.assertRaises(ValueError):
            net.send("sink", {"x": float("nan")})
        with self.assertRaises(ValueError):
            net.schedule_send(-1, "sink", {"x": 1})

    def test_budget_bounds_events_created_during_dispatch(self):
        clock = SimulationClock(max_events_per_advance=3)
        net = SimulatedNetwork(clock, seed=6, profile=NetworkProfile(0, 0, 0))
        net.register("sink", lambda _: None)
        net.schedule_send(0, "sink", {"n": 1})
        net.schedule_send(0, "sink", {"n": 2})
        with self.assertRaisesRegex(RuntimeError, "event budget exceeded during dispatch"):
            clock.advance_to(0)
        self.assertEqual(clock.now, 0)
        self.assertEqual(sum(1 for row in net.trace if row["kind"] == "deliver"), 1)

    def test_event_budget_still_bounds_fast_forward(self):
        clock = SimulationClock(max_events_per_advance=2)
        net = SimulatedNetwork(clock, seed=3, profile=NetworkProfile(0, 0, 0))
        net.register("sink", lambda _: None)
        for i in range(3):
            net.send("sink", {"i": i})
        with self.assertRaises(RuntimeError):
            net.advance_by(0)
        self.assertEqual(clock.now, 0)


if __name__ == "__main__":
    unittest.main()
