import json
import hashlib
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

class EvidenceLedgerTests(unittest.TestCase):
    def setUp(self):
        self.sources = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
        self.counts = json.loads((DATA / "counts.json").read_text(encoding="utf-8"))
        self.definitions = json.loads((DATA / "definitions.json").read_text(encoding="utf-8"))
        self.gaps = json.loads((DATA / "gaps.json").read_text(encoding="utf-8"))

    def test_required_agency_inventory_present(self):
        corpus = " ".join(s["agency"] for s in self.sources)
        for agency in ("DHS OIG", "HHS OIG", "GAO", "ORR", "EOIR", "CBP", "CRS", "Texas"):
            self.assertIn(agency, corpus)
        self.assertTrue(any("ICE" in s["agency"] or "ICE" in s["title"] for s in self.sources))

    def test_metadata_fingerprints_recompute(self):
        fields = ("source_id", "agency", "title", "published_or_updated", "url", "source_type", "scope_note")
        for source in self.sources:
            metadata = {key: source[key] for key in fields}
            canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            self.assertEqual(hashlib.sha256(canonical.encode("utf-8")).hexdigest(), source["metadata_sha256"])


    def test_oig_figures_keep_distinct_cohorts_and_cutoffs(self):
        by_id = {item["measure_id"]: item for item in self.counts}
        self.assertEqual(by_id["C001"]["value"], 448820)
        self.assertEqual(by_id["C003"]["period"], "as of May 2024")
        self.assertEqual(by_id["C002"]["period"], "as of January 2025")
        self.assertNotEqual(by_id["C003"]["period"], by_id["C002"]["period"])
        self.assertIn("DHS_OIG_OIG_24_46", by_id["C003"]["source_ids"])

    def test_nonexistent_addresses_and_runaway_location_unknown_are_distinct(self):
        by_id = {item["measure_id"]: item for item in self.counts}
        self.assertEqual(by_id["C005"]["value"], 34)
        self.assertEqual(by_id["C005"]["status"], "verified_primary")
        self.assertEqual(by_id["C014"]["value"], 600)
        self.assertNotEqual(by_id["C005"]["measure_type"], by_id["C014"]["measure_type"])

    def test_no_contact_dispositions_are_not_mislabeled_as_located(self):
        by_id = {item["measure_id"]: item for item in self.counts}
        self.assertEqual(by_id["C015"]["value"], 248000)
        self.assertEqual(by_id["C016"]["value"], 165000)
        self.assertEqual(by_id["C017"]["value"], 82000)
        self.assertEqual(by_id["C018"]["value"], 55000)
        self.assertNotEqual(by_id["C016"]["measure_type"], "claimed_located")
        self.assertEqual(by_id["C008"]["status"], "user_claim_unverified_methodology")

    def test_source_ids_unique_and_urls_present(self):
        ids = [s["source_id"] for s in self.sources]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertTrue(all(s["url"].startswith("https://") for s in self.sources))

    def test_metadata_fingerprints_are_explicitly_not_content_hashes(self):
        for source in self.sources:
            self.assertRegex(source["metadata_sha256"], r"^[0-9a-f]{64}$")
            self.assertIsNone(source["content_sha256"])
            self.assertIn("not a content hash", source["content_hash_status"])

    def test_counts_are_definition_separated(self):
        categories = {item["measure_type"] for item in self.counts}
        for required in ("transfer_to_hhs", "not_served_nta", "address_defect", "failed_to_appear",
                         "sponsor_release", "pending_eoir_cases", "claimed_located", "claimed_missing"):
            self.assertIn(required, categories)
        self.assertNotEqual(self.definitions["confirmed_missing"]["definition"],
                            self.definitions["not_served_nta"]["definition"])

    def test_claimed_numbers_are_not_misrepresented_as_verified(self):
        for item in self.counts:
            if item["status"].startswith("user_claim") or item["status"].startswith("unverified"):
                self.assertNotEqual(item["status"], "verified_primary")
        self.assertTrue(any(item["value"] == 157000 and item["status"] == "user_claim_unverified_methodology"
                            for item in self.counts))

    def test_no_person_level_data_or_identifiers(self):
        forbidden = {"name", "dob", "date_of_birth", "alien_number", "a_number", "address",
                     "phone", "email", "case_number", "biometric"}
        for source in self.sources:
            self.assertFalse(forbidden.intersection(source.keys()))

    def test_gaps_register_has_owner_and_resolution_test(self):
        self.assertGreaterEqual(len(self.gaps), 8)
        for gap in self.gaps:
            self.assertTrue(gap["gap_id"])
            self.assertTrue(gap["resolution_test"])
            self.assertTrue(gap["evidence_needed"])

    def test_definitions_do_not_conflate_legal_and_safety_status(self):
        for key in ("transferred_to_hhs", "released_to_sponsor", "not_served_nta",
                    "address_unusable", "failed_to_appear", "confirmed_missing"):
            self.assertIn(key, self.definitions)

if __name__ == "__main__":
    unittest.main()
