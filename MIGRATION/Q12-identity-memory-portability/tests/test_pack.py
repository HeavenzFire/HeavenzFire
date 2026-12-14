import io
import json
import os
import random
import tempfile
import unittest
import zipfile
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from identity_portability import pack as q12


class Q12AdversarialTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.source = self.root / "source"
        for category in q12.CATEGORIES:
            (self.source / category).mkdir(parents=True)
        (self.source / "identity" / "profile.json").write_text('{"owner":"test"}')
        (self.source / "memory" / "snapshot.jsonl").write_text('{"note":"private"}\n')
        (self.source / "ledger" / "events.jsonl").write_text("")
        self.password = "correct horse battery staple 2026"
        self.pack = self.root / "export.hfq12"

    def tearDown(self):
        self.tmp.cleanup()

    def reencrypt_raw(self, raw):
        salt, nonce = os.urandom(q12.SALT_LEN), os.urandom(q12.NONCE_LEN)
        encrypted = AESGCM(q12.derive(self.password, salt)).encrypt(
            nonce, raw, q12.MAGIC + salt
        )
        self.pack.write_bytes(q12.MAGIC + salt + nonce + encrypted)

    def zip_raw(self, manifest, members):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", manifest)
            for name, data in members.items():
                z.writestr(name, data)
        return out.getvalue()

    def test_round_trip_and_ciphertext(self):
        q12.export_pack(self.source, self.pack, self.password)
        self.assertNotIn(b"test", self.pack.read_bytes())
        self.assertTrue(q12.verify_pack(self.pack, self.password)["valid"])
        dest = self.root / "destination"
        q12.import_pack(self.pack, dest, self.password)
        self.assertFalse((dest / ".q12-incomplete").exists())
        self.assertEqual((dest / "identity/profile.json").read_text(), '{"owner":"test"}')

    def test_export_refuses_overwrite(self):
        q12.export_pack(self.source, self.pack, self.password)
        original = self.pack.read_bytes()
        with self.assertRaises(FileExistsError):
            q12.export_pack(self.source, self.pack, self.password)
        self.assertEqual(self.pack.read_bytes(), original)

    def test_wrong_password_and_ciphertext_tamper(self):
        q12.export_pack(self.source, self.pack, self.password)
        with self.assertRaises(Exception):
            q12.verify_pack(self.pack, "wrong password phrase")
        raw = bytearray(self.pack.read_bytes())
        raw[-1] ^= 0x80
        self.pack.write_bytes(raw)
        with self.assertRaises(Exception):
            q12.verify_pack(self.pack, self.password)

    def test_import_refuses_existing_empty_destination(self):
        q12.export_pack(self.source, self.pack, self.password)
        dest = self.root / "empty"
        dest.mkdir()
        with self.assertRaises(FileExistsError):
            q12.import_pack(self.pack, dest, self.password)
        self.assertTrue(dest.is_dir())
        self.assertEqual(list(dest.iterdir()), [])

    def test_zip_slip_absolute_and_windows_paths_rejected(self):
        for bad in ("identity/../escape", "identity/..\\escape", "identity/C:/evil",
                    "identity/CON", "identity/name:stream", "/identity/absolute",
                    "identity//double", "identity/trailing."):
            with self.subTest(path=bad), self.assertRaises(ValueError):
                q12.safe_path(bad)

    def test_path_fuzz_rejects_traversal_variants(self):
        rng = random.Random(12014)
        atoms = ["..", ".", "", "CON", "NUL", "x", "x ", "x.", "C:", "é"]
        for _ in range(600):
            parts = [rng.choice(atoms) for _ in range(rng.randint(1, 5))]
            candidate = "identity/" + "/".join(parts)
            try:
                q12.safe_path(candidate)
            except ValueError:
                continue
            self.assertNotIn("..", parts)
            self.assertNotIn("", parts)

    def test_duplicate_manifest_json_keys_rejected(self):
        with self.assertRaises(ValueError):
            q12._strict_json('{"version":1,"version":2}')

    def test_duplicate_and_casefold_paths_rejected(self):
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [
                {"path": "identity/A.json", "size": 1, "sha256": q12.digest(b"x")},
                {"path": "identity/a.json", "size": 1, "sha256": q12.digest(b"x")}
            ]
        }
        raw = self.zip_raw(json.dumps(manifest), {
            "identity/A.json": b"x", "identity/a.json": b"x"
        })
        with self.assertRaises(ValueError):
            q12.inspect_archive(raw)

    def test_archive_path_manifest_mismatch_rejected(self):
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "identity/ok", "size": 2, "sha256": q12.digest(b"ok")}]
        }
        raw = self.zip_raw(json.dumps(manifest), {"identity/elsewhere": b"ok"})
        with self.assertRaises(ValueError):
            q12.inspect_archive(raw)

    def test_uncompressed_size_bomb_rejected_before_read(self):
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "memory/huge", "size": q12.MAX_FILE_BYTES + 1,
                         "sha256": "0" * 64}]
        }
        raw = self.zip_raw(json.dumps(manifest), {"memory/huge": b"x"})
        with self.assertRaises(ValueError):
            q12.inspect_archive(raw)

    def test_compression_ratio_bomb_rejected(self):
        data = b"0" * 2_000_000
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "memory/repetitive", "size": len(data), "sha256": q12.digest(data)}]
        }
        raw = self.zip_raw(json.dumps(manifest), {"memory/repetitive": data})
        with self.assertRaises(ValueError):
            q12.inspect_archive(raw)

    def test_zip_lies_about_uncompressed_size_rejected(self):
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "memory/claimed-small", "size": 1, "sha256": q12.digest(b"A")}]
        }
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("manifest.json", json.dumps(manifest))
            archive.writestr("memory/claimed-small", b"A" * 100000)
        raw = bytearray(out.getvalue())
        central = raw.find(b"PK\x01\x02")
        self.assertGreaterEqual(central, 0)
        import struct
        struct.pack_into("<I", raw, central + 24, 1)  # lie in central directory
        with self.assertRaises((ValueError, zipfile.BadZipFile)):
            q12.inspect_archive(bytes(raw))

    def test_zip_symlink_member_rejected(self):
        info = zipfile.ZipInfo("memory/link")
        info.create_system = 3
        info.external_attr = (0o120777 << 16)
        manifest = {
            "format": "heavenzfire.identity-portability", "version": 2,
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "memory/link", "size": 4, "sha256": q12.digest(b"evil")}]
        }
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as archive:
            archive.writestr("manifest.json", json.dumps(manifest))
            archive.writestr(info, b"evil")
        with self.assertRaises(ValueError):
            q12.inspect_archive(out.getvalue())

    def test_source_symlink_rejected(self):
        external = self.root / "external"
        external.write_text("not part of export")
        try:
            (self.source / "memory" / "link").symlink_to(external)
        except OSError:
            self.skipTest("symlinks unavailable")
        with self.assertRaises(ValueError):
            q12.collect(self.source)

    def test_ledger_chain_and_nonfinite_rejected(self):
        ledger = self.source / "ledger" / "events.jsonl"
        q12.append_ledger(ledger, {"action": "export"})
        q12.append_ledger(ledger, {"action": "import"})
        records = [json.loads(line) for line in ledger.read_text().splitlines()]
        self.assertTrue(q12.verify_ledger(records))
        records[0]["event"]["action"] = "forged"
        with self.assertRaises(ValueError):
            q12.verify_ledger(records)
        with self.assertRaises(ValueError):
            q12.append_ledger(ledger, {"invalid": float("nan")})

    def test_legacy_v1_pack_remains_readable(self):
        legacy_manifest = {
            "format": "heavenzfire.identity-portability", "version": 1,
            "created_utc": "2026-01-01T00:00:00+00:00",
            "categories": list(q12.CATEGORIES),
            "entries": [{"path": "identity/old.json", "size": 2, "sha256": q12.digest(b"{}")}]
        }
        raw = self.zip_raw(json.dumps(legacy_manifest), {"identity/old.json": b"{}"})
        salt, nonce = os.urandom(q12.SALT_LEN), os.urandom(q12.NONCE_LEN)
        from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
        old_key = Scrypt(salt=salt, length=32, n=1 << 14, r=8, p=1).derive(self.password.encode())
        encrypted = AESGCM(old_key).encrypt(nonce, raw, q12.LEGACY_MAGIC + salt)
        self.pack.write_bytes(q12.LEGACY_MAGIC + salt + nonce + encrypted)
        self.assertTrue(q12.verify_pack(self.pack, self.password)["valid"])
        dest = self.root / "legacy-restore"
        q12.import_pack(self.pack, dest, self.password)
        self.assertEqual((dest / "identity/old.json").read_bytes(), b"{}")

    def test_file_directory_prefix_collision_rejected(self):
        entries = [
            {"path": "identity/node", "size": 1, "sha256": q12.digest(b"x")},
            {"path": "identity/node/child", "size": 1, "sha256": q12.digest(b"x")}
        ]
        manifest = {"format": "heavenzfire.identity-portability", "version": 2,
                    "categories": list(q12.CATEGORIES), "entries": entries}
        raw = self.zip_raw(json.dumps(manifest), {"identity/node": b"x", "identity/node/child": b"x"})
        with self.assertRaises(ValueError):
            q12.inspect_archive(raw)

    def test_ledger_lock_blocks_concurrent_writer(self):
        ledger = self.source / "ledger" / "locked.jsonl"
        lock = ledger.with_name(ledger.name + ".q12-lock")
        lock.write_text("another writer")
        with self.assertRaises(FileExistsError):
            q12.append_ledger(ledger, {"action": "blocked"})
        self.assertFalse(ledger.exists())

    def test_import_destination_creation_race_does_not_remove_other_directory(self):
        q12.export_pack(self.source, self.pack, self.password)
        dest = self.root / "race-destination"
        real_mkdir = q12.os.mkdir
        def racing_mkdir(path, *args, **kwargs):
            if Path(path) == dest:
                real_mkdir(path)
                return real_mkdir(path, *args, **kwargs)
            return real_mkdir(path, *args, **kwargs)
        q12.os.mkdir = racing_mkdir
        try:
            with self.assertRaises(FileExistsError):
                q12.import_pack(self.pack, dest, self.password)
        finally:
            q12.os.mkdir = real_mkdir
        self.assertTrue(dest.is_dir())
        self.assertEqual(list(dest.iterdir()), [])

    def test_random_malformed_payloads_never_escape_expected_errors(self):
        rng = random.Random(42)
        for _ in range(150):
            raw = rng.randbytes(rng.randint(0, 512))
            try:
                q12.inspect_archive(raw)
            except (ValueError, zipfile.BadZipFile, KeyError, json.JSONDecodeError, OSError):
                pass
            except Exception as exc:
                self.fail(f"Unexpected exception for malformed input: {type(exc).__name__}: {exc}")


if __name__ == "__main__":
    unittest.main()
