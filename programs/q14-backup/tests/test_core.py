from __future__ import annotations

import io
import json
import tarfile

import pytest

from q14_backup import (
    BackupError, BackupFormatError, IntegrityError,
    create_backup, inspect_backup, restore_backup, verify_backup,
)
from q14_backup.core import MAGIC, SALT_BYTES, NONCE_BYTES, _derive_key
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

PASSWORD = "correct horse battery staple"


def make_source(root):
    root.mkdir(parents=True, exist_ok=True)
    (root / "nested").mkdir()
    (root / "alpha.txt").write_text("local-only fixture", encoding="utf-8")
    (root / "nested" / "beta.bin").write_bytes(b"\x00\x01\x02")
    return root


def test_round_trip_and_manifest(tmp_path):
    source = make_source(tmp_path / "source")
    backup = tmp_path / "device.q14"
    result = create_backup(source, backup, PASSWORD, source_label="synthetic-desktop")
    assert result["file_count"] == 2
    assert verify_backup(backup, PASSWORD)
    details = inspect_backup(backup, PASSWORD)
    assert details["valid"] and details["file_count"] == 2
    restored = tmp_path / "restored"
    outcome = restore_backup(backup, restored, PASSWORD)
    assert outcome["verified"] is True
    assert (restored / "alpha.txt").read_text() == "local-only fixture"
    assert (restored / "nested" / "beta.bin").read_bytes() == b"\x00\x01\x02"


def test_wrong_password_rejected(tmp_path):
    source = make_source(tmp_path / "source")
    backup = tmp_path / "backup.q14"
    create_backup(source, backup, PASSWORD)
    with pytest.raises(IntegrityError):
        verify_backup(backup, "a completely different password")


def test_ciphertext_tampering_rejected(tmp_path):
    source = make_source(tmp_path / "source")
    backup = tmp_path / "backup.q14"
    create_backup(source, backup, PASSWORD)
    blob = bytearray(backup.read_bytes())
    blob[-1] ^= 0x01
    backup.write_bytes(blob)
    with pytest.raises(IntegrityError):
        verify_backup(backup, PASSWORD)


def test_bad_magic_rejected(tmp_path):
    backup = tmp_path / "bad.q14"
    backup.write_bytes(b"not-a-q14-backup" + b"x" * 100)
    with pytest.raises(BackupFormatError):
        verify_backup(backup, PASSWORD)


def test_restore_never_overwrites(tmp_path):
    source = make_source(tmp_path / "source")
    backup = tmp_path / "backup.q14"
    create_backup(source, backup, PASSWORD)
    target = tmp_path / "existing"
    target.mkdir()
    (target / "keep.txt").write_text("keep")
    with pytest.raises(BackupError):
        restore_backup(backup, target, PASSWORD)
    assert (target / "keep.txt").read_text() == "keep"


def test_backup_must_be_outside_source(tmp_path):
    source = make_source(tmp_path / "source")
    with pytest.raises(BackupError):
        create_backup(source, source / "inside.q14", PASSWORD)


def test_symlink_source_rejected(tmp_path):
    source = make_source(tmp_path / "source")
    link = source / "linked"
    try:
        link.symlink_to(source / "alpha.txt")
    except (OSError, NotImplementedError):
        pytest.skip("symlinks unavailable on this platform")
    with pytest.raises(BackupError):
        create_backup(source, tmp_path / "backup.q14", PASSWORD)


def make_encrypted_tar(tmp_path, member_name):
    tar_bytes = io.BytesIO()
    manifest = {"format": "heavenzfire-q14", "version": 1, "created_utc": "test",
                "source_label": "test", "files": [{"path": member_name, "size": 1,
                "sha256": __import__("hashlib").sha256(b"x").hexdigest()}]}
    with tarfile.open(fileobj=tar_bytes, mode="w") as tf:
        for name, data in [("manifest.json", json.dumps(manifest).encode()), (member_name, b"x")]:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    salt, nonce = b"s" * SALT_BYTES, b"n" * NONCE_BYTES
    aad = MAGIC + salt + nonce
    blob = aad + AESGCM(_derive_key(PASSWORD, salt)).encrypt(nonce, tar_bytes.getvalue(), aad)
    path = tmp_path / "crafted.q14"
    path.write_bytes(blob)
    return path


def test_archive_path_traversal_rejected(tmp_path):
    crafted = make_encrypted_tar(tmp_path, "../escape.txt")
    with pytest.raises(BackupFormatError):
        verify_backup(crafted, PASSWORD)
    assert not (tmp_path.parent / "escape.txt").exists()


def test_empty_directory_backup_is_valid(tmp_path):
    source = tmp_path / "empty"
    source.mkdir()
    backup = tmp_path / "empty.q14"
    create_backup(source, backup, PASSWORD)
    assert inspect_backup(backup, PASSWORD)["file_count"] == 0
