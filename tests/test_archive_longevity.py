import base64
import hashlib
import json
import unittest
import os
import tempfile

from tools.archive_longevity import *


def v1_document(rows, **extra):
    result = {
        "format_id": FORMAT_ID,
        "format_version": "1",
        "schema_version": "1.0.0",
        "serialization": SERIALIZATION,
        "payload_encoding": PAYLOAD_ENCODING,
        "created_at": "t",
        "records": rows,
    }
    result.update(extra)
    return result


def v1_row(record_id="r", payload=b"old", media_type="text/plain", digest=None):
    return {
        "record_id": record_id,
        "media_type": media_type,
        "payload_b64": base64.b64encode(payload).decode(),
        "sha256": digest if digest is not None else hashlib.sha256(payload).hexdigest(),
    }


class LongevityTests(unittest.TestCase):
    def test_deterministic_build(self):
        self.assertEqual(
            build_archive({"z": b"z", "a": b"a"}, created_at="t"),
            build_archive({"a": b"a", "z": b"z"}, created_at="t"),
        )

    def test_dual_hashes_and_manifest(self):
        data = build_archive({"x": b"payload"}, created_at="t")
        archive = json.loads(data)
        self.assertEqual(archive["hash_algorithms"], ["sha256", "sha512"])
        self.assertEqual(verify_archive(data)["hashes_checked"], 2)

    def test_empty_archive(self):
        self.assertEqual(verify_archive(build_archive({}, created_at="t"))["records_checked"], 0)

    def test_rng_replay_chunking(self):
        expected = DeterministicRNG("seed").randbytes(70)
        replay = DeterministicRNG("seed")
        self.assertEqual(expected, replay.randbytes(13) + replay.randbytes(57))

    def test_rng_rejects_bad_inputs(self):
        with self.assertRaises(ValueError):
            DeterministicRNG("")
        with self.assertRaises(ValueError):
            DeterministicRNG("x").randbytes(-1)

    def test_payload_tamper(self):
        archive = json.loads(build_archive({"x": b"old"}, created_at="t"))
        archive["records"][0]["payload_b64"] = base64.b64encode(b"new").decode()
        with self.assertRaisesRegex(ValueError, "sha256 mismatch"):
            verify_archive(canonical_json(archive))

    def test_sha512_tamper(self):
        archive = json.loads(build_archive({"x": b"x"}, created_at="t"))
        archive["records"][0]["digests"]["sha512"] = "0" * 128
        with self.assertRaisesRegex(ValueError, "sha512 mismatch"):
            verify_archive(canonical_json(archive))

    def test_unknown_hash_fails_closed(self):
        archive = json.loads(build_archive({}, created_at="t"))
        archive["hash_algorithms"].append("future")
        with self.assertRaisesRegex(ValueError, "algorithm declaration"):
            verify_archive(canonical_json(archive))

    def test_duplicate_json_keys(self):
        with self.assertRaisesRegex(ValueError, "duplicate JSON key"):
            verify_archive(b'{"x":1,"x":2}')

    def test_noncanonical(self):
        with self.assertRaisesRegex(ValueError, "canonical JSON"):
            verify_archive(build_archive({}, created_at="t") + b" ")

    def test_duplicate_ids(self):
        archive = json.loads(build_archive({"x": b"x"}, created_at="t"))
        archive["records"].append(archive["records"][0])
        with self.assertRaisesRegex(ValueError, "duplicate record_id"):
            verify_archive(canonical_json(archive))

    def test_unknown_schema(self):
        archive = json.loads(build_archive({}, created_at="t"))
        archive["schema_version"] = "99"
        with self.assertRaisesRegex(ValueError, "unsupported schema"):
            verify_archive(canonical_json(archive))

    def test_v1_migration(self):
        migrated = migrate_document(v1_document([v1_row()]))
        self.assertEqual(verify_archive(canonical_json(migrated))["hashes_checked"], 2)

    def test_v1_tamper_rejected(self):
        with self.assertRaisesRegex(ValueError, "v1.0 sha256 mismatch"):
            migrate_document(v1_document([v1_row(digest="0" * 64)]))

    def test_bad_id_and_nonbytes(self):
        with self.assertRaises(ValueError):
            build_archive({"../x": b"x"}, created_at="t")
        with self.assertRaises(TypeError):
            build_archive({"x": "x"}, created_at="t")

    def test_timestamp_required(self):
        with self.assertRaises(ValueError):
            build_archive({}, created_at="")

    def test_ambiguous_migration_rejected(self):
        with self.assertRaisesRegex(ValueError, "no unique migration path"):
            migrate_document({"schema_version": "unknown"}, "target")

    def test_duplicate_migration_edge_rejected(self):
        transform = lambda document: {**document, "schema_version": "x2"}
        register_migration("x1", "x2", transform)
        with self.assertRaisesRegex(ValueError, "already registered"):
            register_migration("x1", "x2", transform)

    def test_v1_duplicate_record_id_rejected(self):
        row = v1_row()
        with self.assertRaisesRegex(ValueError, "duplicate v1.0 record_id"):
            migrate_document(v1_document([row, row]))

    def test_v1_unknown_top_level_fields_rejected(self):
        with self.assertRaisesRegex(ValueError, "fields do not match schema"):
            migrate_document(v1_document([], unreviewed_metadata="must not be silently discarded"))

    def test_current_schema_noop_still_validates_archive(self):
        malformed = {"schema_version": SCHEMA_VERSION, "records": []}
        with self.assertRaisesRegex(ValueError, "fields do not match schema"):
            migrate_document(malformed)

    def test_migration_requires_object_input(self):
        with self.assertRaisesRegex(TypeError, "must be an object"):
            migrate_document([("schema_version", "1.0.0")])

    def test_migration_rejects_unhashable_source_schema(self):
        with self.assertRaisesRegex(ValueError, "source schema version required"):
            migrate_document({"schema_version": []})

    def test_v1_migration_rejects_unhashable_record_id(self):
        with self.assertRaisesRegex(ValueError, "invalid v1.0 record_id"):
            migrate_document(v1_document([v1_row(record_id=[])]))

    def test_v1_migration_rejects_invalid_media_type(self):
        with self.assertRaisesRegex(ValueError, "invalid v1.0 media_type"):
            migrate_document(v1_document([v1_row(media_type=17)]))

    def test_v1_migration_rejects_malformed_sha256(self):
        with self.assertRaisesRegex(ValueError, "invalid v1.0 payload or sha256"):
            migrate_document(v1_document([v1_row(digest="not-a-digest")]))




class RestoreDrillTests(unittest.TestCase):
    def test_restore_to_directory_round_trip(self):
        source = {"alpha": b"one", "beta": b"two\\x00three"}
        archive = build_archive(source, created_at="explicit-test-time")
        with tempfile.TemporaryDirectory() as parent:
            destination = os.path.join(parent, "restored")
            result = restore_archive_to_directory(archive, destination)
            self.assertEqual(result["restored_records"], 2)
            self.assertEqual(result["payload_bytes"], sum(map(len, source.values())))
            with open(os.path.join(destination, "alpha.bin"), "rb") as stream:
                self.assertEqual(stream.read(), source["alpha"])
            with open(os.path.join(destination, "beta.bin"), "rb") as stream:
                self.assertEqual(stream.read(), source["beta"])

    def test_restore_verifies_before_creating_destination(self):
        archive = json.loads(build_archive({"alpha": b"safe"}, created_at="t"))
        archive["records"][0]["payload_b64"] = base64.b64encode(b"tampered").decode()
        bad = canonical_json(archive)
        with tempfile.TemporaryDirectory() as parent:
            destination = os.path.join(parent, "restored")
            with self.assertRaisesRegex(ValueError, "sha256 mismatch"):
                restore_archive_to_directory(bad, destination)
            self.assertFalse(os.path.exists(destination))

    def test_restore_never_overwrites_existing_destination(self):
        archive = build_archive({"alpha": b"safe"}, created_at="t")
        with tempfile.TemporaryDirectory() as parent:
            destination = os.path.join(parent, "existing")
            os.mkdir(destination)
            with self.assertRaises(FileExistsError):
                restore_archive_to_directory(archive, destination)
            self.assertEqual(os.listdir(destination), [])

if __name__ == "__main__":
    unittest.main()
