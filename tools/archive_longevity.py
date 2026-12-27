"""Self-describing, dual-hash archive format and deterministic replay primitives."""
import base64
import hashlib
import hmac
import json
import re
import os
import shutil
import tempfile
from collections.abc import Mapping

FORMAT_ID = "heavenzfire.archive"
FORMAT_VERSION = "1"
SCHEMA_VERSION = "1.1.0"
SERIALIZATION = "canonical-json-utf8-v1"
PAYLOAD_ENCODING = "base64-rfc4648"
HASH_ALGORITHMS = ("sha256", "sha512")
RNG_ALGORITHM = "hmac-sha256-counter-v1"
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
_HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_MIGRATIONS = {}


def canonical_json(value):
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def _pairs(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("duplicate JSON key: " + key)
        out[key] = value
    return out


def _decode(data):
    if not isinstance(data, bytes):
        raise TypeError("archive must be bytes")
    try:
        obj = json.loads(data.decode("utf-8"), object_pairs_hook=_pairs)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid UTF-8 JSON") from exc
    if not isinstance(obj, dict):
        raise ValueError("archive root must be object")
    if canonical_json(obj) != data:
        raise ValueError("archive is not canonical JSON")
    return obj


def _digests(payload):
    return {algorithm: hashlib.new(algorithm, payload).hexdigest()
            for algorithm in HASH_ALGORITHMS}


class DeterministicRNG:
    """Replay-only HMAC counter stream. Never use for keys, nonces, salts or tokens."""
    algorithm = RNG_ALGORITHM

    def __init__(self, seed):
        if isinstance(seed, str):
            seed = seed.encode()
        if not isinstance(seed, bytes) or not seed:
            raise ValueError("seed must be non-empty bytes or text")
        self.key = hashlib.sha256(b"HF-REPLAY-SEED-v1\0" + seed).digest()
        self.counter = 0
        self.buffer = bytearray()

    def randbytes(self, length):
        if not isinstance(length, int) or isinstance(length, bool) or length < 0:
            raise ValueError("length must be non-negative integer")
        while len(self.buffer) < length:
            block = hmac.new(
                self.key,
                b"HF-REPLAY-BLOCK-v1\0" + self.counter.to_bytes(16, "big"),
                hashlib.sha256,
            ).digest()
            self.buffer.extend(block)
            self.counter += 1
        result = bytes(self.buffer[:length])
        del self.buffer[:length]
        return result


def build_archive(records, *, created_at, media_types=None):
    if not isinstance(created_at, str) or not created_at:
        raise ValueError("explicit created_at required")
    if not isinstance(records, Mapping):
        raise TypeError("records must be a mapping")
    if media_types is None:
        media_types = {}
    if not isinstance(media_types, Mapping):
        raise TypeError("media_types must be a mapping")

    rows = []
    for record_id in sorted(records):
        if not isinstance(record_id, str) or not _ID.fullmatch(record_id):
            raise ValueError("invalid record_id: " + repr(record_id))
        payload = records[record_id]
        if not isinstance(payload, bytes):
            raise TypeError("record payload must be bytes")
        media_type = media_types.get(record_id, "application/octet-stream")
        if not isinstance(media_type, str) or not media_type:
            raise ValueError("invalid media_type")
        rows.append({
            "record_id": record_id,
            "media_type": media_type,
            "payload_b64": base64.b64encode(payload).decode("ascii"),
            "digests": _digests(payload),
        })

    return canonical_json({
        "format_id": FORMAT_ID,
        "format_version": FORMAT_VERSION,
        "schema_version": SCHEMA_VERSION,
        "serialization": SERIALIZATION,
        "payload_encoding": PAYLOAD_ENCODING,
        "hash_algorithms": list(HASH_ALGORITHMS),
        "deterministic_rng": {
            "algorithm": RNG_ALGORITHM,
            "purpose": "replay-only; never cryptographic material",
        },
        "created_at": created_at,
        "records": rows,
    })


def verify_archive(data):
    archive = _decode(data)
    required = {
        "format_id", "format_version", "schema_version", "serialization",
        "payload_encoding", "hash_algorithms", "deterministic_rng",
        "created_at", "records",
    }
    if set(archive) != required:
        raise ValueError("archive fields do not match schema")
    if (archive["format_id"] != FORMAT_ID
            or archive["format_version"] != FORMAT_VERSION):
        raise ValueError("unsupported archive format")
    if archive["schema_version"] != SCHEMA_VERSION:
        raise ValueError("unsupported schema version: " + repr(archive["schema_version"]))
    if (archive["serialization"] != SERIALIZATION
            or archive["payload_encoding"] != PAYLOAD_ENCODING):
        raise ValueError("unsupported encoding")
    if archive["hash_algorithms"] != list(HASH_ALGORITHMS):
        raise ValueError("hash algorithm declaration mismatch or unsupported algorithm")
    expected_rng = {
        "algorithm": RNG_ALGORITHM,
        "purpose": "replay-only; never cryptographic material",
    }
    if archive["deterministic_rng"] != expected_rng:
        raise ValueError("unknown RNG contract")
    if (not isinstance(archive["created_at"], str) or not archive["created_at"]
            or not isinstance(archive["records"], list)):
        raise ValueError("invalid archive metadata")

    seen = set()
    total = 0
    for record in archive["records"]:
        if (not isinstance(record, dict)
                or set(record) != {"record_id", "media_type", "payload_b64", "digests"}):
            raise ValueError("invalid record envelope")
        record_id = record["record_id"]
        if (not isinstance(record_id, str) or not _ID.fullmatch(record_id)
                or record_id in seen):
            raise ValueError("invalid or duplicate record_id")
        seen.add(record_id)
        if not isinstance(record["media_type"], str) or not record["media_type"]:
            raise ValueError("invalid media_type")
        try:
            payload = base64.b64decode(record["payload_b64"], validate=True)
        except (ValueError, TypeError) as exc:
            raise ValueError("invalid base64 payload") from exc
        digests = record["digests"]
        if not isinstance(digests, dict) or set(digests) != set(HASH_ALGORITHMS):
            raise ValueError("invalid digest declarations")
        actual = _digests(payload)
        for algorithm in HASH_ALGORITHMS:
            supplied = digests[algorithm]
            if (not isinstance(supplied, str)
                    or not hmac.compare_digest(actual[algorithm], supplied)):
                raise ValueError(algorithm + " mismatch for " + record_id)
        total += len(payload)

    if [record["record_id"] for record in archive["records"]] != sorted(seen):
        raise ValueError("records are not sorted")
    return {
        "valid": True,
        "schema_version": archive["schema_version"],
        "records_checked": len(seen),
        "payload_bytes": total,
        "hashes_checked": len(seen) * 2,
        "hash_algorithms": list(HASH_ALGORITHMS),
    }


def register_migration(source, target, transform):
    if (not isinstance(source, str) or not source
            or not isinstance(target, str) or not target
            or source == target or not callable(transform)):
        raise ValueError("invalid migration registration")
    if (source, target) in _MIGRATIONS:
        raise ValueError("migration already registered")
    _MIGRATIONS[(source, target)] = transform


def migrate_document(document, target=SCHEMA_VERSION):
    if not isinstance(document, dict):
        raise TypeError("migration document must be an object")
    if not isinstance(target, str) or not target:
        raise ValueError("target schema version required")
    current = dict(document)
    source = current.get("schema_version")
    if not isinstance(source, str) or not source:
        raise ValueError("source schema version required")
    seen = {source}

    while source != target:
        edges = [
            (destination, transform)
            for (origin, destination), transform in _MIGRATIONS.items()
            if origin == source
        ]
        if len(edges) != 1:
            raise ValueError("no unique migration path from " + source + " to " + target)
        destination, transform = edges[0]
        if destination in seen:
            raise ValueError("migration cycle detected")
        migrated = transform(current)
        if (not isinstance(migrated, dict)
                or migrated.get("schema_version") != destination):
            raise ValueError("migration target mismatch")
        current = migrated
        source = destination
        seen.add(destination)

    # A no-op migration to the current production schema must not bypass validation.
    if target == SCHEMA_VERSION:
        verify_archive(canonical_json(current))
    return current


def _migrate_1_0(old):
    required = {
        "format_id", "format_version", "schema_version", "serialization",
        "payload_encoding", "created_at", "records",
    }
    if set(old) != required:
        raise ValueError("v1.0 archive fields do not match schema")
    if old.get("schema_version") != "1.0.0":
        raise ValueError("unsupported v1.0 schema")
    if old.get("format_id") != FORMAT_ID or old.get("format_version") != FORMAT_VERSION:
        raise ValueError("unsupported v1.0 format")
    if (old.get("serialization") != SERIALIZATION
            or old.get("payload_encoding") != PAYLOAD_ENCODING):
        raise ValueError("unsupported v1.0 encoding")
    rows = old.get("records")
    if not isinstance(rows, list):
        raise ValueError("v1.0 records must be a list")

    payloads = {}
    media_types = {}
    for record in rows:
        if (not isinstance(record, dict)
                or set(record) != {"record_id", "media_type", "payload_b64", "sha256"}):
            raise ValueError("invalid v1.0 record")
        record_id = record["record_id"]
        if not isinstance(record_id, str) or not _ID.fullmatch(record_id):
            raise ValueError("invalid v1.0 record_id")
        if record_id in payloads:
            raise ValueError("duplicate v1.0 record_id")
        media_type = record["media_type"]
        if not isinstance(media_type, str) or not media_type:
            raise ValueError("invalid v1.0 media_type")
        encoded = record["payload_b64"]
        digest = record["sha256"]
        if not isinstance(encoded, str) or not isinstance(digest, str) or not _HEX_SHA256.fullmatch(digest):
            raise ValueError("invalid v1.0 payload or sha256 encoding")
        try:
            payload = base64.b64decode(encoded, validate=True)
        except (ValueError, TypeError) as exc:
            raise ValueError("invalid v1.0 base64") from exc
        actual = hashlib.sha256(payload).hexdigest()
        if not hmac.compare_digest(actual, digest):
            raise ValueError("v1.0 sha256 mismatch")
        payloads[record_id] = payload
        media_types[record_id] = media_type

    return _decode(build_archive(
        payloads, created_at=old["created_at"], media_types=media_types,
    ))


register_migration("1.0.0", SCHEMA_VERSION, _migrate_1_0)


def restore_archive(data):
    """Verify every digest before returning a record-id to payload-bytes mapping."""
    verify_archive(data)
    archive = _decode(data)
    return {
        record["record_id"]: base64.b64decode(record["payload_b64"], validate=True)
        for record in archive["records"]
    }


def restore_archive_to_directory(data, destination):
    """Perform a verified, no-overwrite directory restore using an atomic rename.

    The destination must not already exist. All archive hashes are checked before
    any restored file is written. Files and the staging directory use owner-only
    permissions where the platform supports POSIX modes.
    """
    if not isinstance(destination, (str, os.PathLike)):
        raise TypeError("destination must be a path")
    destination = os.path.abspath(os.fspath(destination))
    parent = os.path.dirname(destination)
    os.makedirs(parent, exist_ok=True)
    if os.path.lexists(destination):
        raise FileExistsError("restore destination already exists")
    payloads = restore_archive(data)
    staging = tempfile.mkdtemp(prefix=".hf-archive-restore-", dir=parent)
    try:
        try:
            os.chmod(staging, 0o700)
        except OSError:
            pass
        for record_id, payload in payloads.items():
            target = os.path.join(staging, record_id + ".bin")
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
            fd = os.open(target, flags, 0o600)
            with os.fdopen(fd, "wb") as stream:
                stream.write(payload)
                stream.flush()
                os.fsync(stream.fileno())
        os.rename(staging, destination)
        try:
            dir_fd = os.open(parent, os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return {
        "restored_records": len(payloads),
        "payload_bytes": sum(len(value) for value in payloads.values()),
        "destination": destination,
    }
