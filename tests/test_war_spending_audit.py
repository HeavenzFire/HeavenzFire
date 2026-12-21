import json
import tempfile
import unittest
from pathlib import Path

from war_spending_audit import (
    AuditLedger, Gate, claims_guard, evaluate_gate, incentive_signals,
    redirect_scenario, sunset_gate, sunset_scan,
)


SOURCE = {"url": "https://example.gov/report/123", "published_at": "2026-01-15"}
EVENT = {
    "event_type": "contract",
    "program_id": "ILLUSTRATIVE-PROGRAM-01",
    "amount_usd": 1250000,
    "source": SOURCE,
}


class LedgerTests(unittest.TestCase):
    def test_hash_chain_verifies_and_tampering_is_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "ledger.jsonl"
            ledger = AuditLedger(path)
            ledger.append(EVENT, recorded_at="2026-01-16T12:00:00+00:00")
            ledger.append({**EVENT, "event_type": "outlay"}, recorded_at="2026-01-17T12:00:00+00:00")
            self.assertEqual(ledger.verify().state, Gate.PASS)
            rows = ledger.records()
            rows[0]["event"]["amount_usd"] = 999
            path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
            self.assertEqual(ledger.verify().state, Gate.FAIL)

    def test_ledger_rejects_entries_without_provenance(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "source_url_and_published_at_required"):
                AuditLedger(Path(tmp) / "ledger.jsonl").append(
                    {"event_type": "appropriation", "amount_usd": 100}
                )
            with self.assertRaisesRegex(ValueError, "authorization_expiry_date_required"):
                AuditLedger(Path(tmp) / "ledger.jsonl").append(
                    {"event_type": "authorization", "source": SOURCE}
                )


class SunsetTests(unittest.TestCase):
    def test_expired_authorization_defaults_to_expire(self):
        result = sunset_gate("2026-01-01", as_of="2026-02-01")
        self.assertEqual(result.state, Gate.FAIL)
        self.assertEqual(result.code, "EXPIRED_DEFAULT_TO_EXPIRE")

    def test_approaching_sunset_holds_for_missing_evidence(self):
        result = sunset_gate("2026-04-01", as_of="2026-01-01", warning_days=180)
        self.assertEqual(result.state, Gate.HOLD)
        self.assertIn("renewal_case_missing", result.reasons)

    def test_sunset_scan_flags_missing_and_approaching_expiry(self):
        results = sunset_scan([
            {"program_id": "MISSING", "record_type": "program"},
            {"program_id": "NEAR", "record_type": "authorization", "expires_on": "2026-04-01"},
        ], as_of="2026-01-01")
        self.assertEqual(results[0]["result"]["state"], int(Gate.HOLD))
        self.assertEqual(results[0]["result"]["code"], "SUNSET_EXPIRY_MISSING")
        self.assertEqual(results[1]["result"]["state"], int(Gate.HOLD))

    def test_renewal_evidence_never_auto_extends_authority(self):
        evidence = [{"source": SOURCE, "finding": "outcomes independently reviewed",
                     "measured_at": "2026-01-10"}]
        result = sunset_gate("2026-01-01", as_of="2026-02-01", renewal_evidence=evidence)
        self.assertEqual(result.state, Gate.HOLD)
        self.assertIn("human_reauthorization_required", result.reasons)


class TernaryAndClaimsTests(unittest.TestCase):
    def test_ternary_pass_hold_fail(self):
        self.assertEqual(evaluate_gate(required={"scope": "FY2026"},
                                       evidence={"scope": "FY2026"}).state, Gate.PASS)
        self.assertEqual(evaluate_gate(required={"scope": "FY2026"},
                                       evidence={}).state, Gate.HOLD)
        self.assertEqual(evaluate_gate(required={"scope": "FY2026"},
                                       evidence={"scope": "FY2025"}).state, Gate.FAIL)

    def test_uncited_numeric_claim_is_rejected(self):
        result = claims_guard({"kind": "estimate", "text": "Spending is $1 trillion"})
        self.assertEqual(result.state, Gate.FAIL)
        self.assertEqual(result.code, "NUMERIC_CLAIM_UNCITED")

    def test_sourced_claim_requires_scope_date_and_uncertainty(self):
        result = claims_guard({"kind": "estimate", "text": "$1.2 billion",
                               "source": SOURCE, "as_of": "2026-01-15",
                               "scope": "one named program, nominal USD",
                               "uncertainty": "estimate range not yet independently reconciled"})
        self.assertEqual(result.state, Gate.PASS)

    def test_verified_fact_with_overstated_certainty_holds(self):
        result = claims_guard({"kind": "verified_fact", "text": "A contract was awarded",
                               "source": SOURCE, "as_of": "2026-01-15",
                               "scope": "contract award record", "uncertainty": "medium"})
        self.assertEqual(result.state, Gate.HOLD)


class IncentiveAndScenarioTests(unittest.TestCase):
    def test_cost_plus_revolving_door_lobbying_jobs_and_district_signals(self):
        records = [
            {"program_id": "P1", "contract_type": "cost_plus", "source": SOURCE},
            {"program_id": "P1", "person_id": "PERSON-REDACTED", "revolving_door": True, "source": SOURCE},
            {"program_id": "P1", "lobbyist_id": "LOBBYIST-REDACTED", "source": SOURCE},
            {"program_id": "P1", "agency_id": "AGENCY-01", "agency_spend_down_incentive": True, "source": SOURCE},
            {"program_id": "P1", "jobs_claimed": 500, "source": SOURCE},
            {"program_id": "P1", "conflict_of_interest_indicator": True, "source": SOURCE},
            {"program_id": "P1", "benefit_share": 0.8, "cost_share": 0.2, "source": SOURCE},
            {"program_id": "P1", "benefit_amount": 80, "recipient_type": "contractor", "district": "TX-01", "source": SOURCE},
            {"program_id": "P1", "benefit_amount": 10, "recipient_type": "community", "district": "TX-02", "source": SOURCE},
            {"program_id": "P1", "benefit_amount": 10, "recipient_type": "community", "district": "TX-03", "source": SOURCE},
        ]
        signals = {item["signal"] for item in incentive_signals(records)}
        self.assertTrue({"COST_PLUS_INCENTIVE", "REVOLVING_DOOR_REVIEW",
                         "LOBBYING_ALIGNMENT_REVIEW", "AGENCY_SPEND_INCENTIVE_REVIEW",
                         "JOBS_CLAIM_UNVERIFIED", "CONFLICT_OF_INTEREST_REVIEW",
                         "CONCENTRATED_BENEFITS_DIFFUSE_COSTS", "CONCENTRATED_CONTRACTOR_BENEFIT",
                         "DISTRICT_SPREAD_PATTERN"} <= signals)

    def test_unsourced_incentive_input_is_not_interpreted(self):
        signals = incentive_signals([{"program_id": "P2", "contract_type": "cost_plus"}])
        self.assertEqual([item["signal"] for item in signals], ["SIGNAL_INPUT_UNSOURCED"])

    def test_redirect_scenario_arithmetic_and_assumptions(self):
        result = redirect_scenario(1000, {"children": 0.4, "veteran_transition": 0.35})
        self.assertEqual(result["scenario_allocations_usd"], {"children": 400.0, "veteran_transition": 350.0})
        self.assertEqual(result["assumptions"]["unallocated_share"], 0.25)
        self.assertTrue(result["not_a_forecast_or_appropriation"])

    def test_redirect_scenario_rejects_overallocation(self):
        with self.assertRaisesRegex(ValueError, "allocation_shares_exceed_one"):
            redirect_scenario(100, {"families": 0.8, "housing": 0.3})


if __name__ == "__main__":
    unittest.main()
