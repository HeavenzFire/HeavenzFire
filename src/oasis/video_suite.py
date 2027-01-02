"""HeavenzFire OASIS video suite: explicit real engines, durable jobs, and receipts.

This module does not download weights, invent frames, or silently fall back to a
procedural renderer. Diffusers models are loaded from local directories only.
Remote inference is a separate, explicit opt-in adapter.
"""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from contextlib import closing
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, Protocol
from urllib.parse import urlsplit


class VideoSuiteError(RuntimeError):
    """Base class for video suite errors."""


class ConfigError(VideoSuiteError, ValueError):
    """Invalid video suite configuration."""


class InvalidRequest(VideoSuiteError, ValueError):
    """Invalid generation request."""


class InvalidJobTransition(VideoSuiteError):
    """A durable job state transition is not permitted."""


class IdempotencyConflict(VideoSuiteError):
    """An idempotency key was reused for a different request."""


class CapabilityError(VideoSuiteError):
    def __init__(self, engine_id: str, blockers: list[str]):
        self.engine_id = engine_id
        self.blockers = tuple(blockers)
        super().__init__(f"engine '{engine_id}' unavailable: " + "; ".join(blockers))


TASKS = ("text-to-video", "image-to-video")
PRESETS: dict[str, dict[str, Any]] = {
    "preview": {"fps": 8, "frames": 25, "width": 512, "height": 288, "steps": 20, "guidance": 6.0},
    "balanced": {"fps": 8, "frames": 49, "width": 720, "height": 480, "steps": 50, "guidance": 6.0},
    "quality": {"fps": 16, "frames": 81, "width": 768, "height": 480, "steps": 50, "guidance": 6.0},
}

MODEL_SPECS: dict[str, dict[str, Any]] = {
    "wan21-t2v-1.3b": {
        "env": "HEAVENZFIRE_VIDEO_MODEL_WAN21_T2V_1_3B",
        "model": "Wan2.1-T2V-1.3B-Diffusers",
        "tasks": ("text-to-video",),
        "pipeline": "WanPipeline",
        "min_vram_mib": 8192,
        "min_ram_gib": 16,
        "min_cuda": (7, 0),
        "offload": "model",
        "precision": "float16",
        "source": "Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
    },
    "cogvideox-2b-t2v": {
        "env": "HEAVENZFIRE_VIDEO_MODEL_COGVIDEOX_2B_T2V",
        "model": "CogVideoX-2B",
        "tasks": ("text-to-video",),
        "pipeline": "CogVideoXPipeline",
        "min_vram_mib": 3500,
        "min_ram_gib": 16,
        "min_cuda": (7, 5),
        "offload": "sequential",
        "precision": "float16",
        "source": "THUDM/CogVideoX-2b",
    },
    "cogvideox-5b-i2v": {
        "env": "HEAVENZFIRE_VIDEO_MODEL_COGVIDEOX_5B_I2V",
        "model": "CogVideoX-5B-I2V",
        "tasks": ("image-to-video",),
        "pipeline": "CogVideoXImageToVideoPipeline",
        "min_vram_mib": 19456,
        "min_ram_gib": 48,
        "min_cuda": (8, 0),
        "offload": "model",
        "precision": "bfloat16",
        "source": "THUDM/CogVideoX-5b-I2V",
    },
    "wan21-i2v-14b": {
        "env": "HEAVENZFIRE_VIDEO_MODEL_WAN21_I2V_14B",
        "model": "Wan2.1-I2V-14B",
        "tasks": ("image-to-video",),
        "pipeline": "WanImageToVideoPipeline",
        "min_vram_mib": 35840,
        "min_ram_gib": 64,
        "min_cuda": (8, 0),
        "offload": "model",
        "precision": "bfloat16",
        "source": "Wan-AI/Wan2.1-I2V-14B-480P-Diffusers",
    },
}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _system_ram_gib() -> float | None:
    try:
        if hasattr(os, "sysconf"):
            return (os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")) / (1024 ** 3)
        if os.name == "nt":
            import ctypes
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            state = MEMORYSTATUSEX()
            state.dwLength = ctypes.sizeof(state)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(state)):
                return state.ullTotalPhys / (1024 ** 3)
    except (OSError, ValueError, AttributeError):
        return None
    return None


@dataclass(frozen=True, slots=True)
class HardwareProfile:
    torch_available: bool = False
    cuda_available: bool = False
    gpu_name: str | None = None
    cuda_capability: tuple[int, int] | None = None
    total_vram_mib: int | None = None
    free_vram_mib: int | None = None
    system_ram_gib: float | None = None

    @classmethod
    def detect(cls) -> "HardwareProfile":
        values: dict[str, Any] = {"system_ram_gib": _system_ram_gib()}
        try:
            import torch
            values["torch_available"] = True
            values["cuda_available"] = bool(torch.cuda.is_available())
            if values["cuda_available"]:
                props = torch.cuda.get_device_properties(0)
                values["gpu_name"] = str(props.name)
                values["cuda_capability"] = tuple(torch.cuda.get_device_capability(0))
                values["total_vram_mib"] = int(props.total_memory // (1024 * 1024))
                free, total = torch.cuda.mem_get_info(0)
                values["free_vram_mib"] = int(free // (1024 * 1024))
                values["total_vram_mib"] = int(total // (1024 * 1024))
        except (ImportError, RuntimeError, OSError, AttributeError):
            values.setdefault("torch_available", importlib.util.find_spec("torch") is not None)
        return cls(**values)

    def as_dict(self) -> dict[str, Any]:
        result = asdict(self)
        if self.cuda_capability:
            result["cuda_capability"] = list(self.cuda_capability)
        return result


@dataclass(frozen=True, slots=True)
class VideoSuiteConfig:
    output_dir: Path
    state_dir: Path
    ffmpeg: str | None
    ffprobe: str | None
    model_paths: Mapping[str, Path] = field(default_factory=dict)
    allow_cloud: bool = False
    cloud_endpoint: str | None = None
    cloud_token: str | None = field(default=None, repr=False, compare=False)
    request_timeout_seconds: int = 900
    max_output_mib: int = 1024
    store_prompts: bool = False
    allow_hosted: bool = False
    hosted_space_id: str = "Lightricks/ltx-video-distilled"

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> "VideoSuiteConfig":
        env = os.environ if environ is None else environ
        output_dir = Path(env.get("HEAVENZFIRE_VIDEO_OUTPUT_DIR", "./data/videos")).expanduser()
        state_dir = Path(env.get("HEAVENZFIRE_VIDEO_STATE_DIR", "./data/video-state")).expanduser()
        ffmpeg = env.get("FFMPEG_PATH") or shutil.which("ffmpeg")
        ffprobe = env.get("FFPROBE_PATH") or shutil.which("ffprobe")
        paths = {engine_id: Path(env[key]).expanduser() for engine_id, spec in MODEL_SPECS.items()
                 if (key := spec["env"]) in env and env[key].strip()}
        allow_cloud = env.get("HEAVENZFIRE_VIDEO_ALLOW_CLOUD", "0").strip() == "1"
        endpoint = env.get("HEAVENZFIRE_VIDEO_CLOUD_ENDPOINT", "").strip() or None
        token = env.get("HEAVENZFIRE_VIDEO_CLOUD_TOKEN", "").strip() or None
        try:
            timeout = int(env.get("HEAVENZFIRE_VIDEO_REQUEST_TIMEOUT", "900"))
            max_output = int(env.get("HEAVENZFIRE_VIDEO_MAX_OUTPUT_MIB", "1024"))
        except ValueError as exc:
            raise ConfigError("video timeout and output limit must be integers") from exc
        if not 1 <= timeout <= 1800:
            raise ConfigError("HEAVENZFIRE_VIDEO_REQUEST_TIMEOUT must be in 1..1800")
        if not 1 <= max_output <= 4096:
            raise ConfigError("HEAVENZFIRE_VIDEO_MAX_OUTPUT_MIB must be in 1..4096")
        if endpoint:
            parsed = urlsplit(endpoint)
            if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
                raise ConfigError("cloud endpoint must be HTTPS without embedded credentials or fragments")
        for name, candidate in (("output", output_dir), ("state", state_dir)):
            if candidate.is_symlink():
                raise ConfigError(f"video {name} directory must not be a symlink")
        if allow_cloud and (not endpoint or not token):
            raise ConfigError("cloud generation requires ALLOW_CLOUD=1, a HTTPS endpoint, and CLOUD_TOKEN")
        if not allow_cloud and token:
            # Keep an accidentally configured token inert; it is never used unless the explicit flag is set.
            allow_cloud = False
        allow_hosted = env.get("HEAVENZFIRE_VIDEO_ALLOW_HOSTED", "0").strip() == "1"
        hosted_space_id = env.get("HEAVENZFIRE_VIDEO_HOSTED_SPACE", "Lightricks/ltx-video-distilled").strip()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,38}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}", hosted_space_id):
            raise ConfigError("HEAVENZFIRE_VIDEO_HOSTED_SPACE must be a Hugging Face owner/name identifier")
        return cls(
            output_dir=output_dir, state_dir=state_dir, ffmpeg=ffmpeg, ffprobe=ffprobe,
            model_paths=paths, allow_cloud=allow_cloud, cloud_endpoint=endpoint, cloud_token=token,
            request_timeout_seconds=timeout, max_output_mib=max_output,
            store_prompts=env.get("HEAVENZFIRE_VIDEO_STORE_PROMPTS", "0").strip() == "1",
            allow_hosted=allow_hosted, hosted_space_id=hosted_space_id,
        )

    def public_dict(self) -> dict[str, Any]:
        return {
            "output_dir": str(self.output_dir), "state_dir": str(self.state_dir),
            "ffmpeg_configured": bool(self.ffmpeg), "ffprobe_configured": bool(self.ffprobe),
            "model_paths": {key: str(value) for key, value in self.model_paths.items()},
            "cloud_enabled": self.allow_cloud, "cloud_endpoint_configured": bool(self.cloud_endpoint),
            "cloud_token_configured": bool(self.cloud_token),
            "request_timeout_seconds": self.request_timeout_seconds,
            "max_output_mib": self.max_output_mib, "store_prompts": self.store_prompts,
            "hosted_enabled": self.allow_hosted, "hosted_space_id": self.hosted_space_id,
        }


@dataclass(frozen=True, slots=True)
class VideoRequest:
    task: str
    prompt: str
    engine: str = "auto"
    preset: str = "balanced"
    image_path: str | None = None
    seed: int = 42
    fps: int = 8
    frames: int = 49
    width: int = 720
    height: int = 480
    steps: int = 50
    guidance: float = 6.0

    @classmethod
    def from_mapping(cls, values: Mapping[str, Any]) -> "VideoRequest":
        allowed = {field.name for field in cls.__dataclass_fields__.values()}
        unknown = set(values) - allowed
        if unknown:
            raise InvalidRequest("unknown request fields: " + ", ".join(sorted(unknown)))
        task = values.get("task", "text-to-video")
        prompt = values.get("prompt")
        preset = values.get("preset", "balanced")
        if task not in TASKS:
            raise InvalidRequest("task must be text-to-video or image-to-video")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4000:
            raise InvalidRequest("prompt must contain 1..4000 non-whitespace characters")
        if preset not in PRESETS:
            raise InvalidRequest("preset must be one of: " + ", ".join(PRESETS))
        defaults = PRESETS[preset]
        def integer(name: str, minimum: int, maximum: int) -> int:
            value = values.get(name, defaults.get(name, getattr(cls, name, None)))
            if type(value) is not int or not minimum <= value <= maximum:
                raise InvalidRequest(f"{name} must be an integer in {minimum}..{maximum}")
            return value
        seed = values.get("seed", 42)
        if type(seed) is not int or not 0 <= seed <= 2**32 - 1:
            raise InvalidRequest("seed must be an integer in 0..4294967295")
        guidance = values.get("guidance", defaults["guidance"])
        if type(guidance) not in (int, float) or not 0 <= float(guidance) <= 30:
            raise InvalidRequest("guidance must be numeric in 0..30")
        image_path = values.get("image_path")
        if task == "image-to-video":
            if not isinstance(image_path, str) or not image_path.strip():
                raise InvalidRequest("image-to-video requires image_path")
            path = Path(image_path).expanduser()
            if path.is_symlink() or not path.is_file():
                raise InvalidRequest("image_path must be an existing regular file, not a symlink")
            with path.open("rb") as stream:
                signature = stream.read(16)
            if not (signature.startswith(b"\x89PNG\r\n\x1a\n") or signature.startswith(b"\xff\xd8\xff")
                    or (signature.startswith(b"RIFF") and signature[8:12] == b"WEBP")):
                raise InvalidRequest("image_path must be a PNG, JPEG, or WebP file")
            image_path = str(path.resolve())
        elif image_path is not None:
            raise InvalidRequest("image_path is only valid for image-to-video")
        width = integer("width", 256, 1920)
        height = integer("height", 256, 1920)
        if width % 16 or height % 16:
            raise InvalidRequest("width and height must be divisible by 16")
        return cls(task=task, prompt=prompt.strip(), engine=str(values.get("engine", "auto")),
                   preset=preset, image_path=image_path, seed=seed,
                   fps=integer("fps", 1, 30), frames=integer("frames", 2, 161),
                   width=width, height=height, steps=integer("steps", 1, 100), guidance=float(guidance))

    def public_dict(self, store_prompt: bool = False) -> dict[str, Any]:
        result = asdict(self)
        if not store_prompt:
            result["prompt"] = None
            result["prompt_sha256"] = hashlib.sha256(self.prompt.encode("utf-8")).hexdigest()
        return result


class VideoEngine(Protocol):
    engine_id: str
    tasks: tuple[str, ...]
    def probe(self, task: str, hardware: HardwareProfile) -> dict[str, Any]: ...
    def generate(self, request: VideoRequest, output_path: Path,
                 progress: Callable[[int, str], None]) -> dict[str, Any]: ...


class DiffusersVideoEngine:
    def __init__(self, engine_id: str, spec: Mapping[str, Any], model_path: Path | None, config: VideoSuiteConfig):
        self.engine_id, self.spec, self.model_path, self.config = engine_id, dict(spec), model_path, config
        self.tasks = tuple(spec["tasks"])

    def probe(self, task: str, hardware: HardwareProfile) -> dict[str, Any]:
        blockers: list[str] = []
        if task not in self.tasks:
            blockers.append(f"model does not support {task}")
        if self.model_path is None:
            blockers.append(f"local model path is not configured ({self.spec['env']})")
        elif self.model_path.is_symlink() or not self.model_path.is_dir():
            blockers.append(f"local model directory is missing or unsafe: {self.model_path}")
        missing = [name for name in ("torch", "diffusers", "transformers", "accelerate", "PIL")
                   if importlib.util.find_spec(name) is None]
        if missing:
            blockers.append("missing Python packages: " + ", ".join(missing))
        if not self.config.ffmpeg or not Path(self.config.ffmpeg).is_file():
            blockers.append("FFmpeg executable is unavailable (set FFMPEG_PATH)")
        if not self.config.ffprobe or not Path(self.config.ffprobe).is_file():
            blockers.append("ffprobe executable is unavailable (set FFPROBE_PATH)")
        if not hardware.torch_available:
            blockers.append("PyTorch is unavailable; CUDA/GPU capability cannot yet be verified")
        elif not hardware.cuda_available:
            blockers.append("PyTorch reports no CUDA-capable NVIDIA GPU")
        if hardware.cuda_capability and hardware.cuda_capability < tuple(self.spec["min_cuda"]):
            blockers.append(f"GPU compute capability {hardware.cuda_capability} is below {self.spec['min_cuda']}")
        if hardware.total_vram_mib is None:
            blockers.append(f"GPU VRAM could not be verified; this path requires at least {self.spec['min_vram_mib']} MiB")
        elif hardware.total_vram_mib < self.spec["min_vram_mib"]:
            blockers.append(f"GPU has {hardware.total_vram_mib} MiB; this path requires at least {self.spec['min_vram_mib']} MiB")
        if hardware.free_vram_mib is not None and hardware.free_vram_mib < self.spec["min_vram_mib"]:
            blockers.append(f"only {hardware.free_vram_mib} MiB GPU memory is free; this path requires {self.spec['min_vram_mib']} MiB free")
        if hardware.system_ram_gib is None or hardware.system_ram_gib < self.spec["min_ram_gib"]:
            blockers.append(f"system RAM needs at least {self.spec['min_ram_gib']} GiB for CPU offload/model staging")
        return {"engine_id": self.engine_id, "kind": "local-diffusers", "tasks": list(self.tasks),
                "available": not blockers, "blockers": blockers,
                "model_path_configured": self.model_path is not None,
                "model_path_exists": bool(self.model_path and self.model_path.is_dir()),
                "required_vram_mib": self.spec["min_vram_mib"], "required_ram_gib": self.spec["min_ram_gib"],
                "precision": self.spec["precision"], "offload": self.spec["offload"]}

    def generate(self, request: VideoRequest, output_path: Path,
                 progress: Callable[[int, str], None]) -> dict[str, Any]:
        if not self.model_path or not self.model_path.is_dir():
            raise CapabilityError(self.engine_id, ["model weights are not installed at the configured local path"])
        import torch
        from PIL import Image
        import diffusers
        pipeline_class = getattr(diffusers, self.spec["pipeline"], None)
        if pipeline_class is None:
            raise VideoSuiteError(f"installed Diffusers does not expose {self.spec['pipeline']}; upgrade the isolated video environment")
        dtype = torch.bfloat16 if self.spec["precision"] == "bfloat16" else torch.float16
        progress(5, "loading-local-weights")
        pipeline = pipeline_class.from_pretrained(str(self.model_path), torch_dtype=dtype, local_files_only=True)
        try:
            if self.spec["offload"] == "sequential":
                pipeline.enable_sequential_cpu_offload()
            else:
                pipeline.enable_model_cpu_offload()
            vae = getattr(pipeline, "vae", None)
            for method in ("enable_slicing", "enable_tiling"):
                if vae is not None and hasattr(vae, method):
                    getattr(vae, method)()
            generator = torch.Generator(device="cpu").manual_seed(request.seed)
            def on_step_end(_pipe, step: int, _timestep: Any, callback_kwargs: dict[str, Any]):
                percent = min(90, 10 + int(80 * (step + 1) / max(1, request.steps)))
                progress(percent, "denoising")
                return callback_kwargs
            kwargs: dict[str, Any] = {
                "prompt": request.prompt, "num_inference_steps": request.steps,
                "num_frames": request.frames, "guidance_scale": request.guidance,
                "height": request.height, "width": request.width,
                "generator": generator, "callback_on_step_end": on_step_end,
            }
            if request.task == "image-to-video":
                with Image.open(request.image_path) as source:
                    kwargs["image"] = source.convert("RGB")
                    progress(8, "conditioning-image-loaded")
                    result = pipeline(**kwargs)
            else:
                result = pipeline(**kwargs)
            frames = result.frames[0]
            if not frames:
                raise VideoSuiteError("Diffusers returned no frames")
            from diffusers.utils import export_to_video
            progress(92, "encoding-mp4")
            export_to_video(frames, str(output_path), fps=request.fps)
            first = frames[0]
            if hasattr(first, "save"):
                poster = output_path.with_name("poster-source.png")
                first.save(poster, format="PNG")
            else:
                import numpy as np
                Image.fromarray(np.asarray(first).astype("uint8")).save(output_path.with_name("poster-source.png"))
            progress(96, "validating-output")
            return {"engine_id": self.engine_id, "model": self.spec["model"],
                    "model_path": str(self.model_path), "precision": self.spec["precision"],
                    "offload": self.spec["offload"], "steps": request.steps,
                    "frames": len(frames), "fps": request.fps,
                    "framework": "diffusers", "weights_source": self.spec["source"],
                    "network_policy": "local-files-only", "data_retention": "local-only"}
        finally:
            del pipeline
            if torch.cuda.is_available():
                torch.cuda.empty_cache()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class CloudVideoEngine:
    """Explicit synchronous cloud adapter. It never runs in automatic routing."""
    engine_id = "cloud-http"
    tasks = TASKS

    def __init__(self, config: VideoSuiteConfig):
        self.config = config

    def probe(self, task: str, hardware: HardwareProfile) -> dict[str, Any]:
        del hardware
        blockers = []
        if task not in self.tasks:
            blockers.append(f"cloud adapter does not support {task}")
        if not self.config.allow_cloud:
            blockers.append("cloud generation is disabled; set HEAVENZFIRE_VIDEO_ALLOW_CLOUD=1 explicitly")
        if not self.config.cloud_endpoint:
            blockers.append("HEAVENZFIRE_VIDEO_CLOUD_ENDPOINT is not configured")
        if not self.config.cloud_token:
            blockers.append("HEAVENZFIRE_VIDEO_CLOUD_TOKEN is not configured")
        return {"engine_id": self.engine_id, "kind": "remote-opt-in", "tasks": list(self.tasks),
                "available": not blockers, "blockers": blockers,
                "network_policy": "sends prompt and optional input image to configured remote endpoint",
                "data_retention": "controlled by remote provider; verify its policy before enabling"}

    def generate(self, request: VideoRequest, output_path: Path,
                 progress: Callable[[int, str], None]) -> dict[str, Any]:
        if not self.config.allow_cloud or not self.config.cloud_endpoint or not self.config.cloud_token:
            raise CapabilityError(self.engine_id, ["cloud generation is not explicitly enabled and configured"])
        payload: dict[str, Any] = {"task": request.task, "prompt": request.prompt, "seed": request.seed,
            "fps": request.fps, "frames": request.frames, "width": request.width, "height": request.height,
            "steps": request.steps, "guidance": request.guidance, "preset": request.preset}
        if request.image_path:
            image_bytes = Path(request.image_path).read_bytes()
            if len(image_bytes) > 25 * 1024 * 1024:
                raise InvalidRequest("cloud image input is limited to 25 MiB")
            payload["image_base64"] = base64.b64encode(image_bytes).decode("ascii")
        request_data = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        req = urllib.request.Request(self.config.cloud_endpoint, data=request_data, method="POST", headers={
            "Content-Type": "application/json", "Accept": "video/mp4",
            "Authorization": "Bearer " + self.config.cloud_token,
            "User-Agent": "HeavenzFire-VideoSuite/1.0"})
        opener = urllib.request.build_opener(_NoRedirect())
        progress(20, "remote-request-sent")
        try:
            with opener.open(req, timeout=self.config.request_timeout_seconds) as response:
                content_type = response.headers.get_content_type().lower()
                if content_type != "video/mp4":
                    raise VideoSuiteError("cloud endpoint must return video/mp4 directly; redirects and asynchronous job URLs are not followed")
                data = response.read(self.config.max_output_mib * 1024 * 1024 + 1)
                if len(data) > self.config.max_output_mib * 1024 * 1024:
                    raise VideoSuiteError("remote video exceeds configured output size limit")
                if len(data) < 12 or data[4:8] != b"ftyp":
                    raise VideoSuiteError("cloud endpoint response is not an MP4 container")
                output_path.write_bytes(data)
                progress(90, "remote-video-received")
                return {"engine_id": self.engine_id, "model": response.headers.get("X-HeavenzFire-Model", "remote-unspecified"),
                        "framework": "configured-http-endpoint", "network_policy": "explicit-remote-opt-in",
                        "data_retention": "remote-provider-policy-unverified"}
        except urllib.error.HTTPError as exc:
            raise VideoSuiteError(f"cloud endpoint returned HTTP {exc.code}") from None
        except urllib.error.URLError as exc:
            raise VideoSuiteError(f"cloud endpoint unavailable: {type(exc.reason).__name__}") from None


class EngineRouter:
    def __init__(self, config: VideoSuiteConfig, hardware: HardwareProfile,
                 engines: list[VideoEngine] | None = None):
        self.config, self.hardware = config, hardware
        self.engines: dict[str, VideoEngine] = {}
        for engine_id, spec in MODEL_SPECS.items():
            self.engines[engine_id] = DiffusersVideoEngine(engine_id, spec, config.model_paths.get(engine_id), config)
        self.engines["cloud-http"] = CloudVideoEngine(config)
        from .video_suite_hf import HuggingFaceLTXSpaceEngine
        self.engines[HuggingFaceLTXSpaceEngine.engine_id] = HuggingFaceLTXSpaceEngine(config)
        for engine in engines or []:
            self.register(engine)

    def register(self, engine: VideoEngine) -> None:
        if not isinstance(getattr(engine, "engine_id", None), str) or not engine.engine_id.strip():
            raise ValueError("plugin engine must declare a non-empty engine_id")
        if engine.engine_id in self.engines:
            raise ValueError(f"engine id already registered: {engine.engine_id}")
        self.engines[engine.engine_id] = engine

    def inspect(self, task: str) -> list[dict[str, Any]]:
        return [engine.probe(task, self.hardware) for engine in self.engines.values()]

    def route(self, task: str, preferred: str = "auto") -> VideoEngine:
        statuses = self.inspect(task)
        by_id = {item["engine_id"]: item for item in statuses}
        if preferred == "auto":
            # Auto means local-only. Cloud is never selected as a fallback.
            local = [item for item in statuses if item.get("kind") in ("local-diffusers", "local-plugin") and item["available"]]
            if not local:
                blockers = [f"{item['engine_id']}: {', '.join(item['blockers'])}" for item in statuses
                            if item.get("kind") == "local-diffusers"]
                raise CapabilityError("auto", blockers or ["no local engine is registered"])
            selected = max(local, key=lambda item: item.get("required_vram_mib", 0))
            return self.engines[selected["engine_id"]]
        if preferred not in self.engines:
            raise CapabilityError(preferred, ["unknown engine id"])
        status = by_id[preferred]
        if not status["available"]:
            raise CapabilityError(preferred, status["blockers"])
        return self.engines[preferred]


class OutputManager:
    def __init__(self, config: VideoSuiteConfig):
        self.config = config
        requested_root = config.output_dir.expanduser()
        if requested_root.is_symlink():
            raise VideoSuiteError("video output root must not be a symlink")
        self.root = requested_root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        if self.root.is_symlink():
            raise VideoSuiteError("video output root must not be a symlink")

    def job_dir(self, job_id: str, attempt: int = 1) -> Path:
        if not job_id.startswith("vid-") or any(ch not in "0123456789abcdef-" for ch in job_id[4:]):
            raise ValueError("invalid video job id")
        if type(attempt) is not int or attempt < 1:
            raise ValueError("attempt must be a positive integer")
        job_root = self.root / job_id
        job_root.mkdir(mode=0o700, parents=False, exist_ok=True)
        if job_root.is_symlink():
            raise VideoSuiteError("video job output directory must not be a symlink")
        folder = job_root / f"attempt-{attempt:03d}"
        folder.mkdir(mode=0o700, parents=False, exist_ok=False)
        return folder

    def verify_mp4(self, path: Path) -> dict[str, Any]:
        if not path.is_file() or path.is_symlink():
            raise VideoSuiteError("engine did not create a regular MP4 output")
        with path.open("rb") as stream:
            head = stream.read(16)
        if len(head) < 12 or head[4:8] != b"ftyp":
            raise VideoSuiteError("output does not contain an MP4 ftyp signature")
        if not self.config.ffprobe or not Path(self.config.ffprobe).is_file():
            raise VideoSuiteError("ffprobe is required to verify the output has a video stream")
        completed = subprocess.run([self.config.ffprobe, "-v", "error", "-show_entries",
            "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", str(path)],
            capture_output=True, text=True, timeout=30, check=False)
        if completed.returncode != 0:
            raise VideoSuiteError("ffprobe rejected generated MP4")
        details = json.loads(completed.stdout)
        streams = [stream for stream in details.get("streams", []) if stream.get("codec_type") == "video"]
        if not streams:
            raise VideoSuiteError("MP4 has no video stream")
        duration = float(details.get("format", {}).get("duration", 0) or 0)
        if duration <= 0:
            raise VideoSuiteError("MP4 has no positive duration")
        return {"duration_seconds": duration, "video_streams": len(streams), "codec": streams[0].get("codec_name"),
                "width": streams[0].get("width"), "height": streams[0].get("height")}

    def create_artifacts(self, job_dir: Path, video_path: Path, request: VideoRequest,
                         engine_data: Mapping[str, Any], job_id: str) -> dict[str, Any]:
        probe = self.verify_mp4(video_path)
        poster = job_dir / "poster.png"
        source_poster = job_dir / "poster-source.png"
        if source_poster.is_file() and not source_poster.is_symlink():
            os.replace(source_poster, poster)
        else:
            if not self.config.ffmpeg or not Path(self.config.ffmpeg).is_file():
                raise VideoSuiteError("FFmpeg is required to extract a poster frame")
            subprocess.run([self.config.ffmpeg, "-nostdin", "-v", "error", "-i", str(video_path),
                "-frames:v", "1", "-update", "1", "-y", str(poster)],
                capture_output=True, timeout=60, check=True)
        metadata = {
            "schema_version": 1, "job_id": job_id, "created_at": _now(),
            "task": request.task, "prompt_sha256": hashlib.sha256(request.prompt.encode("utf-8")).hexdigest(),
            "prompt": request.prompt if self.config.store_prompts else None,
            "request": request.public_dict(store_prompt=False), "engine": dict(engine_data),
            "video": probe, "output_file": "video.mp4", "poster_file": "poster.png",
            "network_policy": engine_data.get("network_policy", "unspecified"),
            "data_retention": engine_data.get("data_retention", "unspecified"),
        }
        metadata_path = job_dir / "metadata.json"
        metadata_path.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        receipt = {
            "schema_version": 1, "job_id": job_id, "created_at": _now(),
            "files": {"video.mp4": {"sha256": _sha256(video_path), "bytes": video_path.stat().st_size},
                      "poster.png": {"sha256": _sha256(poster), "bytes": poster.stat().st_size},
                      "metadata.json": {"sha256": _sha256(metadata_path), "bytes": metadata_path.stat().st_size}},
            "prompt_sha256": metadata["prompt_sha256"], "task": request.task,
            "engine_id": engine_data.get("engine_id"),
        }
        receipt_path = job_dir / "receipt.json"
        receipt_path.write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return {"output_path": str(video_path), "poster_path": str(poster),
                "metadata_path": str(metadata_path), "receipt_path": str(receipt_path),
                "output_sha256": receipt["files"]["video.mp4"]["sha256"],
                "duration_seconds": probe["duration_seconds"]}


class VideoJobQueue:
    """SQLite-backed queue. Work runs only when an operator calls run/run-next."""
    def __init__(self, state_dir: Path | str):
        requested_state = Path(state_dir).expanduser()
        if requested_state.is_symlink():
            raise VideoSuiteError("video state directory must not be a symlink")
        self.state_dir = requested_state.resolve()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        if self.state_dir.is_symlink():
            raise VideoSuiteError("video state directory must not be a symlink")
        self.db_path = self.state_dir / "video-jobs.sqlite3"
        self._lock = threading.RLock()
        with closing(self._connect()) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("""CREATE TABLE IF NOT EXISTS video_jobs (
                job_id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, request_json TEXT NOT NULL,
                state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','failed','cancelled')),
                progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100), phase TEXT NOT NULL DEFAULT 'queued',
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL, engine_id TEXT, output_json TEXT,
                error_code TEXT, error_detail TEXT, attempt INTEGER NOT NULL DEFAULT 0)""")

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.db_path, timeout=30, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA busy_timeout=30000")
        return db

    @staticmethod
    def _decode(row: sqlite3.Row) -> dict[str, Any]:
        return {"job_id": row["job_id"], "state": row["state"], "progress": row["progress"],
                "phase": row["phase"], "created_at": row["created_at"], "updated_at": row["updated_at"],
                "engine_id": row["engine_id"], "output": json.loads(row["output_json"]) if row["output_json"] else None,
                "error_code": row["error_code"], "error_detail": row["error_detail"], "attempt": row["attempt"],
                "request": json.loads(row["request_json"])}

    def get(self, job_id: str) -> dict[str, Any]:
        with closing(self._connect()) as db:
            row = db.execute("SELECT * FROM video_jobs WHERE job_id=?", (job_id,)).fetchone()
        if not row:
            raise KeyError(job_id)
        return self._decode(row)

    def list(self, limit: int = 50) -> list[dict[str, Any]]:
        if not 1 <= limit <= 500:
            raise ValueError("limit must be in 1..500")
        with closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM video_jobs ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
        return [self._decode(row) for row in rows]

    def submit(self, request: VideoRequest, idempotency_key: str | None = None) -> dict[str, Any]:
        key = idempotency_key or uuid.uuid4().hex
        if not isinstance(key, str) or not key.strip() or len(key) > 200:
            raise ValueError("idempotency key must contain 1..200 characters")
        request_json = json.dumps(asdict(request), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        now, job_id = _now(), "vid-" + uuid.uuid4().hex
        with self._lock, closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                old = db.execute("SELECT * FROM video_jobs WHERE idempotency_key=?", (key,)).fetchone()
                if old:
                    if old["request_json"] != request_json:
                        raise IdempotencyConflict("idempotency key belongs to another immutable request")
                    db.execute("COMMIT")
                    return self._decode(old)
                db.execute("INSERT INTO video_jobs(job_id,idempotency_key,request_json,state,created_at,updated_at) VALUES(?,?,?,'queued',?,?)",
                           (job_id, key, request_json, now, now))
                db.execute("COMMIT")
            except Exception:
                db.execute("ROLLBACK")
                raise
        return self.get(job_id)

    def cancel(self, job_id: str) -> dict[str, Any]:
        with self._lock, closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT state FROM video_jobs WHERE job_id=?", (job_id,)).fetchone()
            if row is None:
                db.execute("ROLLBACK")
                raise KeyError(job_id)
            if row["state"] != "queued":
                db.execute("ROLLBACK")
                raise InvalidJobTransition("only queued jobs can be cancelled")
            db.execute("UPDATE video_jobs SET state='cancelled',phase='cancelled',updated_at=? WHERE job_id=?", (_now(), job_id))
            db.execute("COMMIT")
        return self.get(job_id)

    def retry(self, job_id: str) -> dict[str, Any]:
        with self._lock, closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT state FROM video_jobs WHERE job_id=?", (job_id,)).fetchone()
            if row is None:
                db.execute("ROLLBACK")
                raise KeyError(job_id)
            if row["state"] != "failed":
                db.execute("ROLLBACK")
                raise InvalidJobTransition("only failed jobs can be retried")
            db.execute("UPDATE video_jobs SET state='queued',progress=0,phase='queued',error_code=NULL,error_detail=NULL,updated_at=? WHERE job_id=?",
                       (_now(), job_id))
            db.execute("COMMIT")
        return self.get(job_id)

    def claim(self, job_id: str) -> dict[str, Any]:
        with self._lock, closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM video_jobs WHERE job_id=?", (job_id,)).fetchone()
            if row is None:
                db.execute("ROLLBACK")
                raise KeyError(job_id)
            if row["state"] != "queued":
                db.execute("ROLLBACK")
                raise InvalidJobTransition("only queued jobs can run")
            db.execute("UPDATE video_jobs SET state='running',progress=1,phase='starting',attempt=attempt+1,updated_at=? WHERE job_id=?",
                       (_now(), job_id))
            db.execute("COMMIT")
        return self.get(job_id)

    def update_progress(self, job_id: str, progress: int, phase: str) -> None:
        if type(progress) is not int or not 0 <= progress <= 99 or not phase or len(phase) > 80:
            raise ValueError("invalid job progress update")
        with closing(self._connect()) as db:
            db.execute("UPDATE video_jobs SET progress=?,phase=?,updated_at=? WHERE job_id=? AND state='running'",
                       (progress, phase, _now(), job_id))

    def succeed(self, job_id: str, engine_id: str, output: Mapping[str, Any]) -> dict[str, Any]:
        with closing(self._connect()) as db:
            changed = db.execute("UPDATE video_jobs SET state='succeeded',progress=100,phase='complete',engine_id=?,output_json=?,error_code=NULL,error_detail=NULL,updated_at=? WHERE job_id=? AND state='running'",
                (engine_id, json.dumps(dict(output), sort_keys=True), _now(), job_id)).rowcount
        if changed != 1:
            raise InvalidJobTransition("job was not running when success was recorded")
        return self.get(job_id)

    def fail(self, job_id: str, code: str, detail: str) -> dict[str, Any]:
        with closing(self._connect()) as db:
            db.execute("UPDATE video_jobs SET state='failed',phase='failed',error_code=?,error_detail=?,updated_at=? WHERE job_id=? AND state='running'",
                       (code[:80], detail[:1000], _now(), job_id))
        return self.get(job_id)

    def next_queued(self) -> dict[str, Any] | None:
        with closing(self._connect()) as db:
            row = db.execute("SELECT job_id FROM video_jobs WHERE state='queued' ORDER BY created_at,job_id LIMIT 1").fetchone()
        return self.get(row["job_id"]) if row else None


class VideoSuite:
    def __init__(self, config: VideoSuiteConfig | None = None, *, hardware: HardwareProfile | None = None,
                 plugins: list[VideoEngine] | None = None):
        self.config = config or VideoSuiteConfig.from_env()
        self.hardware = hardware or HardwareProfile.detect()
        self.router = EngineRouter(self.config, self.hardware, plugins)
        self.queue = VideoJobQueue(self.config.state_dir)
        self.outputs = OutputManager(self.config)

    def detect(self, task: str = "text-to-video") -> dict[str, Any]:
        if task not in TASKS:
            raise InvalidRequest("task must be text-to-video or image-to-video")
        return {"hardware": self.hardware.as_dict(), "config": self.config.public_dict(),
                "task": task, "engines": self.router.inspect(task),
                "ffmpeg": self.config.ffmpeg, "ffprobe": self.config.ffprobe,
                "presets": PRESETS}

    def register_engine(self, engine: VideoEngine) -> None:
        """Register an explicit engine plugin; plugins never become cloud fallbacks."""
        self.router.register(engine)

    def submit(self, request: VideoRequest | Mapping[str, Any], idempotency_key: str | None = None) -> dict[str, Any]:
        normalized = VideoRequest.from_mapping(asdict(request)) if isinstance(request, VideoRequest) else VideoRequest.from_mapping(request)
        return self.queue.submit(normalized, idempotency_key)

    def status(self, job_id: str) -> dict[str, Any]:
        return self.queue.get(job_id)

    def cancel(self, job_id: str) -> dict[str, Any]:
        return self.queue.cancel(job_id)

    def run(self, job_id: str) -> dict[str, Any]:
        job = self.queue.claim(job_id)
        request = VideoRequest(**job["request"])
        job_dir: Path | None = None
        try:
            engine = self.router.route(request.task, request.engine)
            self.queue.update_progress(job_id, 3, "engine-selected")
            job_dir = self.outputs.job_dir(job_id, job["attempt"])
            video_path = job_dir / "video.mp4"
            engine_data = engine.generate(request, video_path,
                lambda pct, phase: self.queue.update_progress(job_id, max(3, min(98, pct)), phase))
            artifacts = self.outputs.create_artifacts(job_dir, video_path, request, engine_data, job_id)
            return self.queue.succeed(job_id, engine.engine_id, artifacts)
        except Exception as exc:
            if job_dir and job_dir.exists():
                # Keep failed diagnostics metadata only when they contain no model output or credentials.
                try:
                    (job_dir / "failure.json").write_text(json.dumps({"error_code": type(exc).__name__,
                        "detail": str(exc)[:1000], "updated_at": _now()}, indent=2) + "\n", encoding="utf-8")
                except OSError:
                    pass
            return self.queue.fail(job_id, type(exc).__name__, str(exc))

    def run_next(self) -> dict[str, Any] | None:
        queued = self.queue.next_queued()
        return self.run(queued["job_id"]) if queued else None

    def generate(self, request: VideoRequest | Mapping[str, Any], idempotency_key: str | None = None) -> dict[str, Any]:
        job = self.submit(request, idempotency_key)
        if job["state"] == "succeeded":
            return job
        if job["state"] != "queued":
            raise InvalidJobTransition(f"idempotent job is {job['state']}; inspect its job_id before retrying")
        return self.run(job["job_id"])
