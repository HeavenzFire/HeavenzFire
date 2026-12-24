#!/usr/bin/env python3
"""Static guardrail checks for the Ethernet PowerShell script (stdlib only)."""
from pathlib import Path
import re
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "Set-HeavenzFireEthernetPermanent.ps1"
SOURCE = SCRIPT.read_text(encoding="utf-8")


class EthernetScriptSafeguards(unittest.TestCase):
    def test_audit_is_default(self):
        self.assertIn("[switch]$Apply", SOURCE)
        self.assertRegex(SOURCE, r"if\s*\(-not\s*\$Apply\)")
        self.assertIn("AUDIT ONLY: nothing changed.", SOURCE)

    def test_private_profile_is_opt_in(self):
        self.assertIn("[switch]$SetPrivate", SOURCE)
        self.assertRegex(SOURCE, r"if\s*\(\$SetPrivate\s+-and")
        self.assertIn("Set-NetConnectionProfile", SOURCE)

    def test_no_firewall_open_or_forwarding_commands(self):
        forbidden = re.compile(
            r"\b(New-NetFirewallRule|Set-NetFirewallRule|Enable-NetFirewallRule|"
            r"netsh\s+advfirewall\s+firewall\s+add|portproxy)\b", re.IGNORECASE)
        self.assertIsNone(forbidden.search(SOURCE))
        self.assertNotRegex(SOURCE, r"(?i)port\s*forward")

    def test_conflict_refusal_precedes_first_mutation(self):
        refusal = SOURCE.index("if($StaticIP){Assert-StaticAddress")
        first_mutation = SOURCE.index("Set-NetIPInterface -InterfaceIndex $eth.ifIndex")
        self.assertLess(refusal, first_mutation)
        self.assertIn("Refusing possible address conflict", SOURCE)
        self.assertIn("does NOT prove an address is unused", SOURCE)

    def test_protected_ports_loopback_guard(self):
        self.assertIn("foreach($port in 8765,11434)", SOURCE)
        self.assertIn("'127.0.0.1','::1'", SOURCE)
        self.assertIn("Refusing -Apply: port 8765 or 11434", SOURCE)

    def test_backup_verified_before_mutation(self):
        written = SOURCE.index("ConvertTo-Json -Depth 8 | Set-Content")
        verified = SOURCE.index("Backup verification failed")
        mutation = SOURCE.index("Set-NetIPInterface -InterfaceIndex $eth.ifIndex")
        self.assertLess(written, verified)
        self.assertLess(verified, mutation)

    def test_ipv4_ipv6_metrics(self):
        self.assertIn("foreach($family in 'IPv4','IPv6')", SOURCE)
        self.assertIn("-InterfaceMetric 10", SOURCE)
        self.assertIn("-InterfaceMetric 50", SOURCE)


    def test_backup_captures_driver_and_power_restore_state(self):
        self.assertIn("adapterAdvancedProperties=$adapterPropertiesBefore", SOURCE)
        self.assertIn("powerSchemeExport=$powerExport", SOURCE)
        self.assertIn("powercfg /export $powerExport SCHEME_CURRENT", SOURCE)
        self.assertIn("DisplayName,DisplayValue,RegistryKeyword,RegistryValue", SOURCE)


if __name__ == "__main__":
    unittest.main(verbosity=2)
