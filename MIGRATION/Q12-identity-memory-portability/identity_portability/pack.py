"""Offline encrypted identity/memory/ledger portability; no network access."""
import argparse
import hashlib
import json
import os
import secrets
import shutil
import stat
import tempfile
import unicodedata
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b"HFQ12\x02"
LEGACY_MAGIC = b"HFQ12\x01"
SALT_LEN = 16
NONCE_LEN = 12
MAX_PACK_BYTES = 512 * 1024 * 1024
MAX_FILE_BYTES = 128 * 1024 * 1024
MAX_FILES = 10000
MAX_MANIFEST_BYTES = 4 * 1024 * 1024
MAX_COMPRESSION_RATIO = 1000
CATEGORIES = ("identity", "memory", "ledger")
SCRYPT_N = 1 << 15  # 32 MiB working memory at r=8, p=1


def _strict_json(data):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("Duplicate JSON object key")
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=pairs, parse_constant=lambda x: (_ for _ in ()).throw(ValueError("Invalid JSON constant")))


def derive(password, salt):
    if not isinstance(password, str) or len(password) < 16:
        raise ValueError("Passphrase must contain at least 16 characters")
    if not isinstance(salt, bytes) or len(salt) != SALT_LEN:
        raise ValueError("Invalid KDF salt")
    return Scrypt(salt=salt, length=32, n=SCRYPT_N, r=8, p=1).derive(password.encode("utf-8"))


def derive_legacy(password, salt):
    if not isinstance(password, str) or len(password) < 12:
        raise ValueError("Legacy passphrase must contain at least 12 characters")
    if not isinstance(salt, bytes) or len(salt) != SALT_LEN:
        raise ValueError("Invalid legacy KDF salt")
    return Scrypt(salt=salt, length=32, n=1 << 14, r=8, p=1).derive(password.encode("utf-8"))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def _read_bounded(archive, name, limit):
    # Do not trust ZIP central-directory uncompressed sizes: a malicious archive
    # can lie about them. Read at most limit+1 bytes before rejecting.
    with archive.open(name, "r") as member:
        data = member.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Archive member exceeds bounded read limit: " + name)
    return data


def safe_path(name):
    if not isinstance(name, str) or not name or "\x00" in name or "\\" in name:
        raise ValueError("Invalid archive path")
    if name.startswith("/") or name.endswith("/") or "//" in name:
        raise ValueError("Absolute or empty path component")
    parts = name.split("/")
    if parts[0] not in CATEGORIES:
        raise ValueError("Unexpected archive category")
    reserved = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
    for part in parts:
        if part in ("", ".", "..") or part[-1:] in (".", " "):
            raise ValueError("Unsafe path component")
        if any(c in part for c in '<>:"|?*'):
            raise ValueError("Non-portable path component")
        if part.split(".")[0].upper() in reserved:
            raise ValueError("Reserved Windows path component")
        if unicodedata.normalize("NFC", part) != part:
            raise ValueError("Non-normalized Unicode path")
    return PurePosixPath(*parts)


def collect(source):
    source = Path(source)
    if not source.is_dir() or source.is_symlink():
        raise ValueError("Source must be a real directory")
    payload, entries, seen = [], [], set()
    total = 0
    for category in CATEGORIES:
        root = source / category
        if not root.is_dir() or root.is_symlink():
            raise ValueError("Missing or unsafe category: " + category)
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise ValueError("Symlinks are not permitted")
            if path.is_dir():
                continue
            if not path.is_file():
                raise ValueError("Special files are not permitted")
            name = path.relative_to(source).as_posix()
            safe_path(name)
            collision = name.casefold()
            if collision in seen:
                raise ValueError("Case-insensitive path collision")
            seen.add(collision)
            size = path.stat().st_size
            if size > MAX_FILE_BYTES:
                raise ValueError("File size limit exceeded")
            total += size
            if total > MAX_PACK_BYTES:
                raise ValueError("Total source size limit exceeded")
            data = path.read_bytes()
            entries.append({"path": name, "size": len(data), "sha256": digest(data)})
            payload.append((name, data))
            if len(entries) > MAX_FILES:
                raise ValueError("File count limit exceeded")
    manifest = {
        "format": "heavenzfire.identity-portability",
        "version": 2,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "categories": list(CATEGORIES),
        "entries": entries,
    }
    import io
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, sort_keys=True, separators=(",", ":"), allow_nan=False))
        for name, data in payload:
            archive.writestr(name, data)
    raw = stream.getvalue()
    if len(raw) > MAX_PACK_BYTES:
        raise ValueError("Encrypted payload size limit exceeded")
    return raw, manifest


def export_pack(source, output, password):
    raw, manifest = collect(source)
    salt, nonce = secrets.token_bytes(SALT_LEN), secrets.token_bytes(NONCE_LEN)
    encrypted = AESGCM(derive(password, salt)).encrypt(nonce, raw, MAGIC + salt)
    data = MAGIC + salt + nonce + encrypted
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    fd = os.open(str(output), flags, 0o600)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
    except Exception:
        try:
            output.unlink()
        except OSError:
            pass
        raise
    return {"files": len(manifest["entries"]), "encrypted_bytes": len(data), "sha256": digest(data)}


def decrypt(pack, password):
    path = Path(pack)
    maximum = MAX_PACK_BYTES + len(MAGIC) + SALT_LEN + NONCE_LEN + 16
    minimum = len(MAGIC) + SALT_LEN + NONCE_LEN + 16
    with path.open("rb") as handle:
        data = handle.read(maximum + 1)
    if len(data) < minimum or len(data) > maximum:
        raise ValueError("Invalid pack size")
    if data.startswith(MAGIC):
        header, key = MAGIC, derive
    elif data.startswith(LEGACY_MAGIC):
        header, key = LEGACY_MAGIC, derive_legacy
    else:
        raise ValueError("Invalid Q12 pack header")
    offset = len(header)
    salt = data[offset:offset + SALT_LEN]
    nonce = data[offset + SALT_LEN:offset + SALT_LEN + NONCE_LEN]
    return AESGCM(key(password, salt)).decrypt(
        nonce, data[offset + SALT_LEN + NONCE_LEN:], header + salt
    )


def inspect_archive(raw):
    import io
    if len(raw) > MAX_PACK_BYTES:
        raise ValueError("Archive size limit exceeded")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        infos = archive.infolist()
        names = [info.filename for info in infos]
        if len(names) != len(set(names)) or "manifest.json" not in names:
            raise ValueError("Missing manifest or duplicate paths")
        if len(infos) > MAX_FILES + 1:
            raise ValueError("Archive file count limit exceeded")
        by_name = {info.filename: info for info in infos}
        manifest_info = by_name["manifest.json"]
        if manifest_info.file_size > MAX_MANIFEST_BYTES:
            raise ValueError("Manifest size limit exceeded")
        manifest_bytes = _read_bounded(archive, "manifest.json", MAX_MANIFEST_BYTES)
        if len(manifest_bytes) != manifest_info.file_size:
            raise ValueError("Manifest size metadata mismatch")
        manifest = _strict_json(manifest_bytes)
        if not isinstance(manifest, dict) or manifest.get("format") != "heavenzfire.identity-portability" or manifest.get("version") not in (1, 2) or manifest.get("categories") != list(CATEGORIES):
            raise ValueError("Unsupported manifest")
        entries = manifest.get("entries")
        if not isinstance(entries, list) or len(entries) > MAX_FILES:
            raise ValueError("Invalid manifest entries")
        expected, normalized, total = {}, set(), 0
        for entry in entries:
            if not isinstance(entry, dict) or set(entry) != {"path", "size", "sha256"}:
                raise ValueError("Invalid manifest entry schema")
            name = entry["path"]
            safe_path(name)
            if not isinstance(entry["size"], int) or isinstance(entry["size"], bool) or entry["size"] < 0 or entry["size"] > MAX_FILE_BYTES:
                raise ValueError("Invalid file size")
            if not isinstance(entry["sha256"], str) or len(entry["sha256"]) != 64 or any(c not in "0123456789abcdef" for c in entry["sha256"]):
                raise ValueError("Invalid file digest")
            key = name.casefold()
            if key in normalized:
                raise ValueError("Duplicate or case-colliding manifest path")
            normalized.add(key)
            components = key.split("/")
            if any("/".join(components[:i]) in normalized for i in range(1, len(components))):
                raise ValueError("File/directory path collision")
            if any(existing.startswith(key + "/") for existing in normalized if existing != key):
                raise ValueError("File/directory path collision")
            expected[name] = entry
            total += entry["size"]
        if total > MAX_PACK_BYTES:
            raise ValueError("Uncompressed total size limit exceeded")
        if set(names) != set(expected) | {"manifest.json"}:
            raise ValueError("Archive/manifest mismatch")
        for name, entry in expected.items():
            info = by_name[name]
            mode = (info.external_attr >> 16) & 0xFFFF
            file_type = stat.S_IFMT(mode)
            if stat.S_ISLNK(mode) or file_type not in (0, stat.S_IFREG):
                raise ValueError("Non-regular archive member")
            if info.is_dir() or info.file_size != entry["size"] or info.file_size > MAX_FILE_BYTES:
                raise ValueError("Archive member size/type mismatch")
            if info.compress_size == 0 and info.file_size > 0:
                raise ValueError("Invalid compression metadata")
            if info.compress_size and info.file_size / info.compress_size > MAX_COMPRESSION_RATIO:
                raise ValueError("Suspicious compression ratio")
            data = _read_bounded(archive, name, entry["size"])
            if len(data) != entry["size"] or digest(data) != entry["sha256"]:
                raise ValueError("Integrity failure: " + name)
        return expected


def verify_pack(pack, password):
    raw = decrypt(pack, password)
    entries = inspect_archive(raw)
    return {"valid": True, "files": len(entries), "encrypted_bytes": Path(pack).stat().st_size}


def import_pack(pack, destination, password):
    import io
    dest = Path(destination)
    if dest.exists() or dest.is_symlink():
        raise FileExistsError("Destination must not exist; import never overwrites")
    raw = decrypt(pack, password)
    entries = inspect_archive(raw)
    dest.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".q12-stage-", dir=dest.parent))
    reserved = False
    reservation_identity = None
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            for name in entries:
                target = stage.joinpath(*safe_path(name).parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open("xb") as handle:
                    handle.write(_read_bounded(archive, name, entries[name]["size"]))
        for category in CATEGORIES:
            (stage / category).mkdir(exist_ok=True)
        # Exclusive mkdir is the portable no-clobber reservation. Never use
        # os.replace(stage, dest): POSIX may replace a concurrently-created empty dir.
        os.mkdir(dest)
        reserved = True
        reservation_stat = dest.stat(follow_symlinks=False)
        reservation_identity = (reservation_stat.st_dev, reservation_stat.st_ino)
        marker = dest / ".q12-incomplete"
        marker_fd = os.open(str(marker), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        os.close(marker_fd)
        for category in CATEGORIES:
            os.rename(stage / category, dest / category)
        marker.unlink()
        stage.rmdir()
    except Exception:
        shutil.rmtree(stage, ignore_errors=True)
        if reserved and dest.is_dir() and not dest.is_symlink():
            current = dest.stat(follow_symlinks=False)
            if reservation_identity == (current.st_dev, current.st_ino):
                shutil.rmtree(dest, ignore_errors=True)
        raise
    return {"imported": True, "files": len(entries), "destination": str(dest)}


def verify_ledger(records):
    previous = "0" * 64
    for index, record in enumerate(records, 1):
        if not isinstance(record, dict) or set(record) != {"sequence", "previous_hash", "event", "hash"}:
            raise ValueError("Invalid ledger record schema")
        body = {key: record[key] for key in ("sequence", "previous_hash", "event")}
        try:
            encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        except (TypeError, ValueError) as exc:
            raise ValueError("Ledger event is not canonical JSON") from exc
        expected = digest(encoded)
        if not isinstance(record["sequence"], int) or isinstance(record["sequence"], bool) or record["sequence"] != index or not isinstance(record["previous_hash"], str) or record["previous_hash"] != previous or not isinstance(record["hash"], str) or record["hash"] != expected:
            raise ValueError("Ledger chain invalid at record " + str(index))
        previous = expected
    return True


def append_ledger(path, event):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lock_path = path.with_name(path.name + ".q12-lock")
    lock_fd = os.open(str(lock_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(lock_fd, str(os.getpid()).encode("ascii"))
        records = [_strict_json(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()] if path.exists() else []
        verify_ledger(records)
        body = {"sequence": len(records) + 1, "previous_hash": records[-1]["hash"] if records else "0" * 64, "event": event}
        encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        record = {**body, "hash": digest(encoded)}
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        return record
    finally:
        os.close(lock_fd)
        try:
            lock_path.unlink()
        except FileNotFoundError:
            pass


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    for command in ("export", "verify", "import"):
        child = sub.add_parser(command)
        child.add_argument("--pack", required=True)
        child.add_argument("--passphrase-file", required=True)
        if command == "export":
            child.add_argument("--source", required=True)
        if command == "import":
            child.add_argument("--destination", required=True)
    args = parser.parse_args()
    password = Path(args.passphrase_file).read_text(encoding="utf-8").rstrip("\r\n")
    if args.cmd == "export":
        result = export_pack(args.source, args.pack, password)
    elif args.cmd == "verify":
        result = verify_pack(args.pack, password)
    else:
        result = import_pack(args.pack, args.destination, password)
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
