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


    def test_georgia_78_is_preserved_as_unverified_and_not_state_care_data(self):
        by_id = {item["measure_id"]: item for item in self.counts}
        self.assertEqual(by_id["C019"]["value"], 78)
        self.assertEqual(by_id["C019"]["status"], "user_supplied_lead_only_unverified_primary_source_locator_pending")
        self.assertEqual(by_id["C020"]["value"], 1790)
        self.assertEqual(by_id["C021"]["value"], 410)
        self.assertNotEqual(by_id["C019"]["measure_type"], by_id["C020"]["measure_type"])

    def test_atlanta_greenville_edges_are_source_scoped_and_not_overlinked(self):
        cases = json.loads((DATA / "cases.json").read_text(encoding="utf-8"))
        geography = json.loads((DATA / "geography.json").read_text(encoding="utf-8"))
        by_id = {item["case_id"]: item for item in cases}
        self.assertEqual(by_id["GA-GREENE-2013-I20-CONVICTION"]["status"], "adjudicated")
        self.assertEqual(by_id["GA-GREENE-2023-SC-ATLANTA-CHARGE"]["status"], "charged_not_adjudicated_in_source")
        unresolved = geography["unresolved_links"][0]
        self.assertEqual(unresolved["from"], "greenville_sc")
        self.assertEqual(unresolved["status"], "not_established_in_sources_reviewed")
        self.assertFalse(any(e["from"] == "greenville_sc" and e["status"] != "not_established_in_sources_reviewed" for e in geography["edges"]))

    def test_geography_edges_have_source_and_case_provenance(self):
        geography = json.loads((DATA / "geography.json").read_text(encoding="utf-8"))
        for edge in geography["edges"]:
            self.assertTrue(edge["source_ids"])
            self.assertTrue(edge["case_id"])
            self.assertIn(edge["status"], {"adjudicated_case_record", "charged_not_adjudicated_in_source", "official_operation_outcome"})

    def test_retention_conflict_does_not_infer_destruction(self):
        retention = json.loads((DATA / "retention.json").read_text(encoding="utf-8"))
        by_id = {item["authority_id"]: item for item in retention["records_authorities"]}
        self.assertIn("50 years", by_id["NARA_DAA_0292_2019_0009_0001"]["retention"])
        self.assertIn("5 years", by_id["ORR_POLICY_GUIDE_SECTION_5_4"]["retention"])
        self.assertEqual(retention["conflict_assessment"]["status"], "nara_authority_reconciled_for_federal_uac_records_provider_policy_scope_still_requires_crosswalk")
        self.assertIn("prior ORR authorization", by_id["ORR_POLICY_GUIDE_SECTION_5_4"]["retention"])
        self.assertIn("never infer destruction", retention["erasure_reconstruction_protocol"]["steps"][-1])

    def test_new_source_metadata_fingerprints_recompute(self):
        fields = ("source_id", "agency", "title", "published_or_updated", "url", "source_type", "scope_note")
        for source in self.sources:
            metadata = {key: source[key] for key in fields}
            canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            self.assertEqual(hashlib.sha256(canonical.encode("utf-8")).hexdigest(), source["metadata_sha256"])

    def test_case_and_geography_files_contain_no_person_level_identifiers(self):
        forbidden = {"name", "dob", "date_of_birth", "alien_number", "a_number", "address", "phone", "email", "case_number", "biometric"}
        for filename in ("cases.json", "geography.json"):
            payload = json.loads((DATA / filename).read_text(encoding="utf-8"))
            def walk(obj):
                if isinstance(obj, dict):
                    self.assertFalse(forbidden.intersection(obj.keys()))
                    for value in obj.values(): walk(value)
                elif isinstance(obj, list):
                    for value in obj: walk(value)
            walk(payload)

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


    def test_transport_mode_register_preserves_adjudication_and_non_edges(self):
        payload = json.loads((DATA / "transport_modes.json").read_text(encoding="utf-8"))
        sources = {item["source_id"]: item for item in payload["sources"]}
        records = {item["record_id"]: item for item in payload["records"]}
        self.assertEqual(set(sources), {sid for record in payload["records"] for sid in record["source_ids"]})
        fields = ("source_id", "agency", "title", "published_or_updated", "url", "source_type", "scope_note")
        for source in sources.values():
            metadata = {key: source[key] for key in fields}
            canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            self.assertEqual(hashlib.sha256(canonical.encode("utf-8")).hexdigest(), source["metadata_sha256"])
            self.assertIsNone(source["content_sha256"])
        self.assertEqual(records["AK-KOTZEBUE-BOAT-2021"]["transport_mode"], "boat")
        self.assertEqual(records["AK-KOTZEBUE-BOAT-2021"]["corridor_status"], "mode documented; water corridor not established")
        self.assertEqual(records["TX-GREENVILLE-2014-TRANSPORT-CONVICTION"]["corridor_status"], "no Greenville-origin corridor established")
        self.assertEqual(records["IA-GA-AIR-2011"]["case_status"], "adjudicated_guilty_plea_and_sentence")
        self.assertTrue(all(item["status"] != "established" for item in payload["non_edges"]))
        forbidden = {"name", "dob", "date_of_birth", "alien_number", "a_number", "address", "phone", "email", "biometric"}
        def walk(obj):
            if isinstance(obj, dict):
                self.assertFalse(forbidden.intersection(obj.keys()))
                for value in obj.values(): walk(value)
            elif isinstance(obj, list):
                for value in obj: walk(value)
        walk(payload)

    def test_new_hunt_county_and_north_texas_cases_keep_status_and_scope_distinct(self):
        cases = {item["case_id"]: item for item in json.loads((DATA / "cases.json").read_text(encoding="utf-8"))}
        self.assertEqual(cases["TX-HUNT-GREENVILLE-BARRETT-2018-2022"]["status"],
                         "adjudicated_jury_verdict_and_sentence_reported_by_texas_ag")
        self.assertEqual(cases["NTX-SAN-ANTONIO-DALLAS-FORT-WORTH-2026"]["status"],
                         "charged_not_adjudicated_in_source")
        transport = json.loads((DATA / "transport_modes.json").read_text(encoding="utf-8"))
        records = {item["record_id"]: item for item in transport["records"]}
        self.assertEqual(records["NTX-SAN-ANTONIO-DALLAS-BUS-2026"]["case_status"],
                         "charged_not_adjudicated_in_source")
        self.assertNotIn("greenville", records["NTX-SAN-ANTONIO-DALLAS-BUS-2026"]["documented_origin"].lower())
        self.assertTrue(any(edge.get("from") == "greenville_tx" and edge.get("status") == "not_established"
                            for edge in transport["non_edges"]))

    def test_retention_authority_crosswalk_marks_2016_as_superseded(self):
        retention = json.loads((DATA / "retention.json").read_text(encoding="utf-8"))
        by_id = {item["authority_id"]: item for item in retention["records_authorities"]}
        self.assertEqual(by_id["NARA_DAA_0292_2016_0012_SUPERSEDED"]["status"], "superseded_not_current_authority")
        self.assertIn("DO NOT USE", by_id["NARA_DAA_0292_2016_0012_SUPERSEDED"]["retention"])
        self.assertEqual(by_id["ORR_UAC_SORN_2026"]["status"], "published_federal_register_notice")
        self.assertIn("50 years", by_id["ORR_UAC_SORN_2026"]["retention"])

    def test_greenville_hsi_case_is_adjudicated_but_not_a_greenville_corridor(self):
        cases = {item["case_id"]: item for item in json.loads((DATA / "cases.json").read_text(encoding="utf-8"))}
        record = cases["TX-GREENVILLE-2014-HSI-CONVICTION"]
        self.assertEqual(record["status"], "adjudicated_jury_conviction_and_life_sentence")
        self.assertIn("criminal complaint", record["summary"])
        self.assertIn("no indictment text located", record["safety_note"].lower())
        transport = json.loads((DATA / "transport_modes.json").read_text(encoding="utf-8"))
        item = next(row for row in transport["records"] if row["record_id"] == "TX-GREENVILLE-2014-TRANSPORT-CONVICTION")
        self.assertEqual(item["corridor_status"], "no Greenville-origin corridor established")
        source = next(row for row in transport["sources"] if row["source_id"] == "DOJ_WDTX_GREENVILLE_2015")
        self.assertIn("criminal complaint", source["scope_note"])
if __name__ == "__main__":
    unittest.main()
