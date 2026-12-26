"""Local-first creator job runtime; standard library only."""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Mapping, Protocol


class StudioError(Exception):
    """Base service error."""


class ProviderError(StudioError):
    """Provider contract or execution error."""


class IdempotencyConflict(StudioError):
    """An idempotency key was reused for different request content."""


class UnsupportedMediaType(StudioError):
    """No registered provider can serve a requested media type."""


class JobState(str, Enum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class MediaType(str, Enum):
    IMAGE = "image"
    VIDEO = "video"
    AUDIO = "audio"
    CODE = "code"
    TEXT = "text"


@dataclass(frozen=True, slots=True)
class StudioConfig:
    data_dir: Path
    telemetry_enabled: bool = False
    external_providers_enabled: bool = False
    max_prompt_chars: int = 20_000
    max_output_bytes: int = 16 * 1024 * 1024

    def __post_init__(self):
        if self.telemetry_enabled:
            raise ValueError("telemetry is permanently disabled")
        if self.external_providers_enabled:
            raise ValueError("external providers are disabled in this release")
        if not 1 <= self.max_prompt_chars <= 100_000:
            raise ValueError("max_prompt_chars must be between 1 and 100000")
        if not 1 <= self.max_output_bytes <= 64 * 1024 * 1024:
            raise ValueError("max_output_bytes must be between 1 and 64 MiB")

    @classmethod
    def from_env(cls, data_dir: str | Path | None = None) -> "StudioConfig":
        if os.getenv("CREATOR_STUDIO_TELEMETRY", "off").lower() in {"1", "true", "yes", "on"}:
            raise ValueError("CREATOR_STUDIO_TELEMETRY cannot be enabled")
        if os.getenv("CREATOR_STUDIO_EXTERNAL_PROVIDERS", "off").lower() in {"1", "true", "yes", "on"}:
            raise ValueError("CREATOR_STUDIO_EXTERNAL_PROVIDERS cannot be enabled")
        return cls(Path(data_dir or os.getenv("CREATOR_STUDIO_DATA", "./creator-data")))


@dataclass(frozen=True, slots=True)
class ProviderResult:
    data: bytes
    media_type: str


class Provider(Protocol):
    provider_id: str
    provider_version: str
    network_policy: str
    data_retention: str
    supported_media: frozenset[MediaType]

    def generate(self, prompt: str, media_type: MediaType, config: Mapping[str, object]) -> ProviderResult: ...


@dataclass(frozen=True, slots=True)
class Job:
    job_id: str
    idempotency_key: str
    media_type: MediaType
    prompt: str
    provider_id: str
    state: JobState
    created_at: str
    updated_at: str
    output_path: str | None = None
    output_sha256: str | None = None
    output_media_type: str | None = None
    error_code: str | None = None

    def as_dict(self) -> dict[str, object]:
        return {
            "job_id": self.job_id, "idempotency_key": self.idempotency_key,
            "media_type": self.media_type.value, "prompt": self.prompt,
            "provider_id": self.provider_id, "state": self.state.value,
            "created_at": self.created_at, "updated_at": self.updated_at,
            "output_path": self.output_path, "output_sha256": self.output_sha256,
            "output_media_type": self.output_media_type, "error_code": self.error_code,
        }


class LocalDraftProvider:
    """Materializes creator-supplied text/code locally; does not synthesize AI content."""
    provider_id = "local-draft"
    provider_version = "1.0"
    network_policy = "none"
    data_retention = "none"
    supported_media = frozenset({MediaType.TEXT, MediaType.CODE})

    def generate(self, prompt: str, media_type: MediaType, config: Mapping[str, object]) -> ProviderResult:
        if media_type not in self.supported_media:
            raise UnsupportedMediaType("local draft provider supports text and code only")
        return ProviderResult(prompt.encode("utf-8"), "text/plain; charset=utf-8")


class OfflineMockProvider:
    """Explicit test/development adapter; emits JSON metadata, never real media."""
    provider_id = "offline-mock"
    provider_version = "1.0"
    network_policy = "none"
    data_retention = "none"
    supported_media = frozenset(MediaType)

    def generate(self, prompt: str, media_type: MediaType, config: Mapping[str, object]) -> ProviderResult:
        payload = json.dumps({
            "mock": True, "notice": "metadata fixture; not generated media",
            "requested_media_type": media_type.value,
            "prompt_sha256": hashlib.sha256(prompt.encode("utf-8")).hexdigest(),
            "config": dict(config),
        }, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
        return ProviderResult(payload, "application/vnd.heavenzfire.creator-mock+json")


class ProviderRegistry:
    def __init__(self):
        self._providers: dict[str, Provider] = {}

    def register(self, provider: Provider) -> None:
        pid = getattr(provider, "provider_id", None)
        if not isinstance(pid, str) or not pid.strip():
            raise ProviderError("provider_id_required")
        if pid in self._providers:
            raise ProviderError("provider_already_registered")
        if getattr(provider, "network_policy", None) != "none":
            raise ProviderError("provider_network_policy_rejected")
        if getattr(provider, "data_retention", None) != "none":
            raise ProviderError("provider_retention_policy_rejected")
        supported = getattr(provider, "supported_media", None)
        if not isinstance(supported, frozenset) or not supported:
            raise ProviderError("provider_media_contract_invalid")
        if not all(isinstance(item, MediaType) for item in supported):
            raise ProviderError("provider_media_contract_invalid")
        self._providers[pid] = provider

    def get(self, provider_id: str) -> Provider:
        try:
            return self._providers[provider_id]
        except KeyError as exc:
            raise ProviderError("provider_not_found") from exc

    def resolve(self, media_type: MediaType, provider_id: str | None = None) -> Provider:
        if provider_id:
            provider = self.get(provider_id)
            if media_type not in provider.supported_media:
                raise UnsupportedMediaType("provider_media_unsupported")
            return provider
        matches = [p for p in self._providers.values() if media_type in p.supported_media]
        if not matches:
            raise UnsupportedMediaType("no_provider_for_media_type")
        if len(matches) > 1:
            preferred = [provider for provider in matches if provider.provider_id == "local-draft"]
            if preferred:
                return preferred[0]
            raise ProviderError("provider_selection_required")
        return matches[0]

    def ids(self) -> tuple[str, ...]:
        return tuple(sorted(self._providers))


class CreatorStudio:
    SCHEMA_VERSION = 1

    def __init__(self, config: StudioConfig, registry: ProviderRegistry | None = None):
        self.config = config
        requested_dir = Path(self.config.data_dir).expanduser()
        if requested_dir.is_symlink():
            raise StudioError("data directory must not be a symlink")
        data_dir = requested_dir.resolve()
        data_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir = data_dir
        self.artifact_dir = data_dir / "artifacts"
        self.artifact_dir.mkdir(exist_ok=True)
        self.db_path = data_dir / "creator_studio.sqlite3"
        self.registry = registry or ProviderRegistry()
        if registry is None:
            self.registry.register(LocalDraftProvider())
        self._lock = threading.RLock()
        self._initialize()

    @contextmanager
    def _connect(self):
        db = sqlite3.connect(self.db_path, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=15000")
        try:
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")

    def _initialize(self):
        with self._connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("""CREATE TABLE IF NOT EXISTS creator_jobs (
                job_id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE,
                media_type TEXT NOT NULL, prompt TEXT NOT NULL, config_json TEXT NOT NULL,
                provider_id TEXT NOT NULL, state TEXT NOT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                output_path TEXT, output_sha256 TEXT, output_media_type TEXT, error_code TEXT
            )""")
            db.execute("UPDATE creator_jobs SET state='failed', error_code='interrupted', updated_at=? WHERE state='running'",
                       (self._now(),))

    @staticmethod
    def _from_row(row: sqlite3.Row) -> Job:
        return Job(
            row["job_id"], row["idempotency_key"], MediaType(row["media_type"]),
            row["prompt"], row["provider_id"], JobState(row["state"]),
            row["created_at"], row["updated_at"], row["output_path"],
            row["output_sha256"], row["output_media_type"], row["error_code"],
        )

    def submit(self, media_type: str | MediaType, prompt: str, idempotency_key: str,
               provider_id: str | None = None, config: Mapping[str, object] | None = None) -> Job:
        try:
            kind = media_type if isinstance(media_type, MediaType) else MediaType(media_type)
        except (ValueError, TypeError) as exc:
            raise UnsupportedMediaType("unsupported_media_type") from exc
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > self.config.max_prompt_chars:
            raise ValueError("prompt_invalid")
        if not isinstance(idempotency_key, str) or not idempotency_key.strip() or len(idempotency_key) > 200:
            raise ValueError("idempotency_key_invalid")
        snapshot = json.dumps(dict(config or {}), sort_keys=True, separators=(",", ":"), allow_nan=False)
        provider = self.registry.resolve(kind, provider_id)
        now = self._now()
        job_id = "studio-" + uuid.uuid4().hex
        with self._lock, self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT * FROM creator_jobs WHERE idempotency_key=?", (idempotency_key,)).fetchone()
            if existing:
                if (existing["media_type"] != kind.value or existing["prompt"] != prompt
                    or existing["config_json"] != snapshot or existing["provider_id"] != provider.provider_id):
                    raise IdempotencyConflict("idempotency_key_conflict")
                db.commit()
                return self._from_row(existing)
            db.execute("""INSERT INTO creator_jobs
                (job_id,idempotency_key,media_type,prompt,config_json,provider_id,state,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,?,?)""",
                (job_id, idempotency_key, kind.value, prompt, snapshot, provider.provider_id,
                 JobState.QUEUED.value, now, now))
            db.commit()
        return self.get(job_id)

    def get(self, job_id: str) -> Job:
        with self._connect() as db:
            row = db.execute("SELECT * FROM creator_jobs WHERE job_id=?", (job_id,)).fetchone()
        if row is None:
            raise KeyError("job_not_found")
        return self._from_row(row)

    def run(self, job_id: str) -> Job:
        with self._lock, self._connect() as db:
            row = db.execute("SELECT * FROM creator_jobs WHERE job_id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError("job_not_found")
            job = self._from_row(row)
            if job.state is not JobState.QUEUED:
                raise StudioError("job_not_queued")
            changed = db.execute("UPDATE creator_jobs SET state=?,updated_at=? WHERE job_id=? AND state=?",
                                 (JobState.RUNNING.value, self._now(), job_id, JobState.QUEUED.value)).rowcount
            if changed != 1:
                raise StudioError("job_state_conflict")
            db.commit()
        provider = self.registry.get(job.provider_id)
        try:
            if provider.network_policy != "none" or provider.data_retention != "none":
                raise ProviderError("provider_policy_rejected")
            with self._connect() as db:
                row = db.execute("SELECT config_json FROM creator_jobs WHERE job_id=?", (job_id,)).fetchone()
            result = provider.generate(job.prompt, job.media_type, json.loads(row["config_json"]))
            if not isinstance(result, ProviderResult) or not isinstance(result.data, bytes):
                raise ProviderError("provider_result_invalid")
            if not result.data or len(result.data) > self.config.max_output_bytes:
                raise ProviderError("provider_output_size_invalid")
            if not isinstance(result.media_type, str) or not result.media_type:
                raise ProviderError("provider_media_type_invalid")
            digest = hashlib.sha256(result.data).hexdigest()
            filename = f"{job_id}.bin"
            target = self.artifact_dir / filename
            temp = self.artifact_dir / (filename + ".tmp")
            temp.write_bytes(result.data)
            os.replace(temp, target)
            with self._connect() as db:
                db.execute("""UPDATE creator_jobs SET state=?,updated_at=?,output_path=?,
                    output_sha256=?,output_media_type=?,error_code=NULL WHERE job_id=? AND state=?""",
                    (JobState.SUCCEEDED.value, self._now(), filename, digest, result.media_type,
                     job_id, JobState.RUNNING.value))
                db.commit()
        except Exception as exc:
            code = exc.args[0] if isinstance(exc, (ProviderError, UnsupportedMediaType)) and exc.args else "provider_execution_failed"
            with self._connect() as db:
                db.execute("UPDATE creator_jobs SET state=?,updated_at=?,error_code=? WHERE job_id=?",
                           (JobState.FAILED.value, self._now(), str(code)[:80], job_id))
                db.commit()
        return self.get(job_id)

    def artifact(self, job_id: str) -> tuple[bytes, str]:
        job = self.get(job_id)
        if job.state is not JobState.SUCCEEDED or not job.output_path:
            raise StudioError("artifact_not_ready")
        path = (self.artifact_dir / job.output_path).resolve()
        if path.parent != self.artifact_dir.resolve():
            raise StudioError("artifact_path_invalid")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != job.output_sha256:
            raise StudioError("artifact_integrity_failed")
        return data, job.output_media_type or "application/octet-stream"

    def status(self) -> dict[str, object]:
        return {
            "service": "heavenzfire-creator-studio",
            "schema": "heavenzfire.creator-studio.v1",
            "mode": "local-only",
            "telemetry": False,
            "external_providers_enabled": False,
            "providers": list(self.registry.ids()),
            "media_types": [item.value for item in MediaType],
        }
