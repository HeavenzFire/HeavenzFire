import json
import tempfile
import unittest
from unittest.mock import patch

from wardenclyffe_sim import hfide_cli as cli


class HfideCliTests(unittest.TestCase):
    def test_ram_gate_routes_local_at_threshold(self):
        self.assertEqual(cli.route_for(3584), "local")
        self.assertEqual(cli.route_for(3585), "local")

    def test_ram_below_gate_routes_cloud(self):
        self.assertEqual(cli.route_for(3583), "cloud")
        self.assertEqual(cli.route_for(0), "cloud")

    def test_branch_is_non_main(self):
        self.assertEqual(cli.BRANCH, "hardbake/local-orchestrator-dots")
        self.assertNotEqual(cli.BRANCH, "main")

    def test_queue_is_read_only_and_has_slices(self):
        queue = cli.read_queue()
        self.assertIn("queued_slices", queue)
        self.assertIsInstance(queue["queued_slices"], list)

    def test_invalid_auth_blocks_cloud_dispatch(self):
        with patch.object(cli, "gh_auth_ok", return_value=False):
            self.assertEqual(cli.cloud_dispatch(), 3)

    def test_cli_does_not_create_telemetry_files(self):
        self.assertFalse((cli.ROOT / "telemetry.jsonl").exists())


if __name__ == "__main__":
    unittest.main()
