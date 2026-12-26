import json
import tempfile
import unittest
from pathlib import Path

from guardian_gate import (
    GuardianAction,
    GuardianSwitches,
    authorize_guardian_action,
    load_switches,
    parse_switches,
    run_guarded_action,
    SCHEMA,
    SWITCH_NAMES,
)


def off_fixture():
    return {"schema": SCHEMA, **{name: False for name in SWITCH_NAMES}}


class GuardianGateTests(unittest.TestCase):
    def test_committed_example_switches_are_all_off(self):
        path = Path(__file__).with_name("guardian-switches.example.json")
        switches = load_switches(path)
        self.assertTrue(switches.config_valid)
        self.assertTrue(all(getattr(switches, name) is False for name in SWITCH_NAMES))

    def test_missing_config_resolves_all_off(self):
        with tempfile.TemporaryDirectory() as directory:
            switches = load_switches(Path(directory) / "missing.json")
        self.assertFalse(switches.config_valid)
        self.assertTrue(all(getattr(switches, name) is False for name in SWITCH_NAMES))

    def test_malformed_config_resolves_all_off(self):
        switches = parse_switches("{not-json")
        self.assertFalse(switches.config_valid)
        self.assertTrue(all(getattr(switches, name) is False for name in SWITCH_NAMES))

    def test_duplicate_json_keys_are_ambiguous_and_resolve_all_off(self):
        duplicate = (
            '{"schema":"' + SCHEMA + '","guardian_service_enabled":true,'
            '"guardian_service_enabled":false,"guardian_read_enabled":false,'
            '"guardian_contact_enabled":false,"payment_execution_enabled":false,'
            '"public_communications_enabled":false}'
        )
        switches = parse_switches(duplicate)
        self.assertFalse(switches.config_valid)
        self.assertTrue(all(getattr(switches, name) is False for name in SWITCH_NAMES))

    def test_incomplete_unknown_or_non_boolean_config_resolves_all_off(self):
        incomplete = off_fixture()
        incomplete.pop("guardian_contact_enabled")
        unknown = {**off_fixture(), "enable_everything": True}
        malformed_type = {**off_fixture(), "guardian_service_enabled": "false"}
        for candidate in (incomplete, unknown, malformed_type):
            switches = parse_switches(candidate)
            self.assertFalse(switches.config_valid)
            self.assertTrue(all(getattr(switches, name) is False for name in SWITCH_NAMES))

    def test_off_blocks_guarded_action(self):
        switches = parse_switches(off_fixture())
        called = []
        decision, result = run_guarded_action(
            switches, GuardianAction.READ, lambda: called.append("ran"),
            guardian_authorized=True, guardian_consent_confirmed=True,
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.reason_code, "GUARDIAN_SERVICE_OFF")
        self.assertIsNone(result)
        self.assertEqual(called, [])

    def test_off_blocks_contact_and_no_send_path_fires(self):
        switches = parse_switches(off_fixture())
        sends = []
        decision, _ = run_guarded_action(
            switches, GuardianAction.CONTACT, lambda: sends.append("send"),
            guardian_authorized=True, guardian_consent_confirmed=True,
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(sends, [])

    def test_missing_authorization_or_consent_blocks_action(self):
        switches = parse_switches(off_fixture())
        for authorized, consent, reason in (
            (False, True, "GUARDIAN_AUTHORIZATION_REQUIRED"),
            (True, False, "GUARDIAN_CONSENT_REQUIRED"),
        ):
            decision = authorize_guardian_action(
                switches, GuardianAction.READ,
                guardian_authorized=authorized,
                guardian_consent_confirmed=consent,
            )
            self.assertFalse(decision.allowed)
            self.assertEqual(decision.reason_code, reason)

    def test_unknown_action_fails_closed(self):
        switches = parse_switches(off_fixture())
        decision = authorize_guardian_action(switches, "SEND_EVERYTHING")
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.reason_code, "ACTION_UNKNOWN")


if __name__ == "__main__":
    unittest.main()
