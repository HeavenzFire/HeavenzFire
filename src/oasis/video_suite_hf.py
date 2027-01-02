"""Anonymous Hugging Face ZeroGPU Gradio adapter for LTX Video.

All requests for a generation use one HTTP/2 client so Space-side sessions remain
pinned to one proxy replica. This adapter is intentionally explicit: it sends
the prompt and (for I2V) source image to a third party and consumes ZeroGPU quota.
"""
from __future__ import annotations

import importlib.util
import json
import mimetypes
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Mapping
from urllib.parse import quote, urljoin, urlsplit


class HostedSpaceError(RuntimeError):
    """Hosted Space, quota, or Gradio API failure."""


class HuggingFaceLTXSpaceEngine:
    engine_id = "hf-ltx-video-zero"
    tasks = ("text-to-video", "image-to-video")
    DEFAULT_SPACE = "Lightricks/ltx-video-distilled"
    MAX_FREE_DURATION_SECONDS = 7.0
    RESERVED_GPU_SECONDS = 60
    GPU_PROFILE = "large (Space default)"
    QUOTA_MULTIPLIER = 1

    def __init__(self, config: Any, *, client_factory: Callable[..., Any] | None = None):
        self.config = config
        self.space_id = config.hosted_space_id
        self.client_factory = client_factory

    @staticmethod
    def _base_url(space_id: str) -> str:
        owner, name = space_id.split("/", 1)
        slug = (owner + "-" + name).lower().replace("_", "-").replace(".", "-")
        return f"https://{slug}.hf.space"

    def probe(self, task: str, hardware: Any) -> dict[str, Any]:
        del hardware
        blockers: list[str] = []
        if task not in self.tasks:
            blockers.append(f"hosted Space does not support {task}")
        if not self.config.allow_hosted:
            blockers.append("hosted inference is disabled; set HEAVENZFIRE_VIDEO_ALLOW_HOSTED=1")
        if importlib.util.find_spec("httpx") is None:
            blockers.append("httpx is missing; install httpx[http2]>=0.27")
        if not self.config.ffmpeg or not Path(self.config.ffmpeg).is_file():
            blockers.append("FFmpeg is unavailable; hosted output requires FFmpeg for poster extraction (set FFMPEG_PATH)")
        if not self.config.ffprobe or not Path(self.config.ffprobe).is_file():
            blockers.append("ffprobe is unavailable; hosted output requires ffprobe for MP4 validation (set FFPROBE_PATH)")
        return {
            "engine_id": self.engine_id,
            "kind": "remote-opt-in",
            "provider": "Hugging Face Spaces ZeroGPU",
            "space_id": self.space_id,
            "tasks": list(self.tasks),
            "available": not blockers,
            "blockers": blockers,
            "remote_status": "not-probed; checked at job execution",
            "gpu_profile": self.GPU_PROFILE,
            "quota_cost_multiplier": self.QUOTA_MULTIPLIER,
            "reserved_gpu_seconds_per_short_job": self.RESERVED_GPU_SECONDS,
            "anonymous_daily_quota_seconds": 120,
            "network_policy": "prompt and optional source image are sent to the configured public Space",
            "data_retention": "Space operator retention policy is not verified here",
            "automatic_routing": False,
        }

    @staticmethod
    def _find_video(value: Any) -> dict[str, Any] | None:
        if isinstance(value, list):
            for item in value:
                found = HuggingFaceLTXSpaceEngine._find_video(item)
                if found:
                    return found
            return None
        if isinstance(value, dict):
            # Gradio Video outputs wrap FileData under the "video" property.
            for key in ("video", "data", "value"):
                if key in value:
                    found = HuggingFaceLTXSpaceEngine._find_video(value[key])
                    if found:
                        return found
            path = value.get("path")
            url = value.get("url")
            mime = str(value.get("mime_type") or "")
            if (isinstance(path, str) and path.lower().endswith(".mp4")) or (
                    isinstance(url, str) and ".mp4" in url.lower()) or mime == "video/mp4":
                return value
            return None
        if isinstance(value, str) and ".mp4" in value.lower():
            return {"path": value}
        return None

    @staticmethod
    def _response_json(response: Any, operation: str) -> Any:
        response.raise_for_status()
        try:
            return response.json()
        except (ValueError, TypeError) as exc:
            raise HostedSpaceError(f"Space returned invalid JSON during {operation}") from exc

    @staticmethod
    def _file_url(file_data: Mapping[str, Any], base_url: str, api_prefix: str) -> str:
        raw_url = file_data.get("url")
        if isinstance(raw_url, str) and raw_url.strip():
            target = urljoin(base_url + "/", raw_url)
        else:
            path = file_data.get("path")
            if not isinstance(path, str) or not path.strip():
                raise HostedSpaceError("Gradio completed but returned no downloadable MP4 file path")
            if path.startswith("/gradio_api/file=") or path.startswith("/file="):
                target = urljoin(base_url, path)
            else:
                target = urljoin(base_url, api_prefix + "/file=" + quote(path, safe="/:"))
        parsed = urlsplit(target)
        base_host = urlsplit(base_url).hostname
        if parsed.scheme != "https" or not parsed.hostname:
            raise HostedSpaceError("Space returned a non-HTTPS file URL")
        if parsed.hostname != base_host and not (
            parsed.hostname == "huggingface.co" or parsed.hostname.endswith(".huggingface.co")
        ):
            raise HostedSpaceError("Space returned a file URL outside the Hugging Face host boundary")
        return target

    def generate(self, request: Any, output_path: Path,
                 progress: Callable[[int, str], None]) -> dict[str, Any]:
        if not self.config.allow_hosted:
            raise HostedSpaceError("hosted inference is disabled; set HEAVENZFIRE_VIDEO_ALLOW_HOSTED=1")
        if importlib.util.find_spec("httpx") is None and self.client_factory is None:
            raise HostedSpaceError("httpx[http2]>=0.27 is required for replica-pinned ZeroGPU requests")
        if not self.config.ffmpeg or not Path(self.config.ffmpeg).is_file():
            raise HostedSpaceError("FFmpeg is unavailable; install it or set FFMPEG_PATH before consuming hosted GPU quota")
        if not self.config.ffprobe or not Path(self.config.ffprobe).is_file():
            raise HostedSpaceError("ffprobe is unavailable; install it or set FFPROBE_PATH before consuming hosted GPU quota")

        duration_seconds = request.frames / float(request.fps)
        if duration_seconds > self.MAX_FREE_DURATION_SECONDS:
            raise HostedSpaceError(
                f"this anonymous ZeroGPU route is capped at {self.MAX_FREE_DURATION_SECONDS:.1f}s; "
                f"requested duration is {duration_seconds:.2f}s. Longer jobs may consume more than the "
                "published anonymous quota and are blocked rather than risking paid credits"
            )
        if request.task == "image-to-video" and not request.image_path:
            raise HostedSpaceError("image-to-video requires a local source image")
        if request.task not in self.tasks:
            raise HostedSpaceError(f"unsupported task: {request.task}")

        if self.client_factory is None:
            import httpx
            client = httpx.Client(http2=True, timeout=self.config.request_timeout_seconds, follow_redirects=False)
        else:
            client = self.client_factory(http2=True, timeout=self.config.request_timeout_seconds,
                                         follow_redirects=False)

        base_url = self._base_url(self.space_id)
        try:
            progress(2, "connecting-to-huggingface-space")
            config_response = client.get(base_url + "/config")
            if config_response.status_code != 200:
                raise HostedSpaceError(f"Hugging Face Space /config returned HTTP {config_response.status_code}")
            space_config = self._response_json(config_response, "Space configuration")
            api_prefix = str(space_config.get("api_prefix") or "/gradio_api").rstrip("/")
            if not api_prefix.startswith("/"):
                raise HostedSpaceError("Space returned an invalid Gradio API prefix")
            api_name = "text_to_video" if request.task == "text-to-video" else "image_to_video"
            dependency = next((entry for index, entry in enumerate(space_config.get("dependencies", []))
                               if entry.get("api_name") in (api_name, "/" + api_name)), None)
            if dependency is None:
                available = sorted(str(entry.get("api_name")) for entry in space_config.get("dependencies", [])
                                   if entry.get("api_name"))
                raise HostedSpaceError(
                    f"Space API endpoint '{api_name}' is unavailable; published endpoints: {available[:20]}"
                )
            dependency_id = dependency.get("id")
            if not isinstance(dependency_id, int):
                raise HostedSpaceError("Space endpoint metadata has no numeric function id")

            image_input: Any = None
            if request.task == "image-to-video":
                image_path = Path(request.image_path)
                image_bytes = image_path.read_bytes()
                if len(image_bytes) > 25 * 1024 * 1024:
                    raise HostedSpaceError("source image exceeds the 25 MiB hosted upload limit")
                mime = mimetypes.guess_type(image_path.name)[0] or "application/octet-stream"
                progress(5, "uploading-source-image-to-public-space")
                uploaded_response = client.post(
                    base_url + api_prefix + "/upload",
                    files=[("files", (image_path.name, image_bytes, mime))],
                )
                uploaded = self._response_json(uploaded_response, "source image upload")
                if not isinstance(uploaded, list) or not uploaded:
                    raise HostedSpaceError("Space did not return an uploaded source-image path")
                uploaded_item = uploaded[0]
                uploaded_path = uploaded_item.get("path") if isinstance(uploaded_item, dict) else uploaded_item
                if not isinstance(uploaded_path, str) or not uploaded_path:
                    raise HostedSpaceError("Space returned an invalid uploaded source-image path")
                image_input = {"path": uploaded_path, "meta": {"_type": "gradio.FileData"}}

            # The argument order is read from the published app.py for the named
            # endpoint. LTX Video exposes 13 inputs on each of these two routes.
            width = max(256, min(1280, round(request.width / 32) * 32))
            height = max(256, min(1280, round(request.height / 32) * 32))
            guidance = max(1.0, min(10.0, float(request.guidance)))
            effective_duration = max(0.3, min(self.MAX_FREE_DURATION_SECONDS, duration_seconds))
            negative_prompt = "worst quality, inconsistent motion, blurry, jittery, distorted"
            hidden_image = None
            hidden_video = None
            if request.task == "text-to-video":
                data = [
                    request.prompt, negative_prompt, hidden_image, hidden_video,
                    height, width, "text-to-video", effective_duration, 9,
                    request.seed, False, guidance, False,
                ]
            else:
                data = [
                    request.prompt, negative_prompt, image_input, hidden_video,
                    height, width, "image-to-video", effective_duration, 9,
                    request.seed, False, guidance, False,
                ]

            session_hash = "hf-" + uuid.uuid4().hex
            progress(8, "joining-zero-gpu-queue")
            join_response = client.post(
                base_url + api_prefix + "/queue/join",
                json={"data": data, "fn_index": dependency_id, "event_data": None,
                      "trigger_id": None, "session_hash": session_hash},
            )
            if join_response.status_code not in (200, 201):
                body = getattr(join_response, "text", "")[:500]
                raise HostedSpaceError(f"ZeroGPU queue rejected the request (HTTP {join_response.status_code}): {body}")

            completed_data: Any = None
            progress(10, "waiting-for-zero-gpu")
            queue_url = base_url + api_prefix + "/queue/data"
            with client.stream("GET", queue_url, params={"session_hash": session_hash}) as stream:
                if stream.status_code != 200:
                    raise HostedSpaceError(f"ZeroGPU event stream returned HTTP {stream.status_code}")
                for raw_line in stream.iter_lines():
                    if not raw_line:
                        continue
                    line = raw_line.decode("utf-8", errors="replace") if isinstance(raw_line, bytes) else str(raw_line)
                    if not line.startswith("data:"):
                        continue
                    try:
                        event = json.loads(line[5:].strip())
                    except json.JSONDecodeError:
                        continue
                    message = event.get("msg")
                    if message == "process_starts":
                        progress(18, "zero-gpu-inference-started")
                    elif message == "process_generating":
                        progress(55, "zero-gpu-generating-video")
                    elif message == "process_completed":
                        if not event.get("success"):
                            detail = str(event.get("output") or event.get("error") or "generation failed")[:500]
                            raise HostedSpaceError("Hosted model generation failed: " + detail)
                        completed_data = (event.get("output") or {}).get("data")
                        break
                    elif message == "queue_full":
                        raise HostedSpaceError("Hugging Face Space queue is full; no video was generated")
                    elif message == "unexpected_error":
                        detail = str(event.get("message") or "Gradio session error")[:500]
                        if event.get("session_not_found"):
                            detail += " (Space replica changed or session expired; request not retried to avoid duplicate GPU use)"
                        raise HostedSpaceError(detail)
            if completed_data is None:
                raise HostedSpaceError("ZeroGPU event stream ended without a completed generation event")

            video_data = self._find_video(completed_data)
            if not video_data:
                raise HostedSpaceError("Space reported completion but returned no MP4 output")
            file_url = self._file_url(video_data, base_url, api_prefix)
            progress(90, "downloading-generated-mp4")
            download = client.get(file_url, follow_redirects=True)
            download.raise_for_status()
            final_host = urlsplit(str(download.url)).hostname or ""
            if final_host != urlsplit(base_url).hostname and not (
                final_host == "huggingface.co" or final_host.endswith(".huggingface.co")
            ):
                raise HostedSpaceError("MP4 download redirected outside the Hugging Face host boundary")
            max_bytes = self.config.max_output_mib * 1024 * 1024
            content_length = download.headers.get("content-length")
            if content_length and int(content_length) > max_bytes:
                raise HostedSpaceError("hosted MP4 exceeds configured output-size limit")
            chunks, total = [], 0
            for chunk in download.iter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    raise HostedSpaceError("hosted MP4 exceeds configured output-size limit")
                chunks.append(chunk)
            video_bytes = b"".join(chunks)
            if len(video_bytes) < 12 or video_bytes[4:8] != b"ftyp":
                raise HostedSpaceError("Hugging Face Space output is not an MP4 container")
            output_path.write_bytes(video_bytes)
            progress(96, "hosted-mp4-downloaded-and-validated")
            return {
                "engine_id": self.engine_id,
                "model": "LTX Video 0.9.8 Distilled (hosted)",
                "space_id": self.space_id,
                "space_api": api_name,
                "framework": "Gradio Spaces API",
                "gpu": "Hugging Face ZeroGPU large (default)",
                "gpu_quota_multiplier": self.QUOTA_MULTIPLIER,
                "reserved_gpu_seconds": self.RESERVED_GPU_SECONDS,
                "effective_duration_seconds": effective_duration,
                "effective_width": width,
                "effective_height": height,
                "effective_fps": 30,
                "requested_steps": request.steps,
                "requested_steps_applied": False,
                "sampling": "Space-managed LTX distilled schedule",
                "frame_mapping": "requested frames/fps converted to duration; LTX rounds output to N*8+1 frames",
                "guidance_scale": guidance,
                "texture_upsampling": False,
                "network_policy": "explicit-remote-opt-in; prompt and optional image sent to public Space",
                "data_retention": "remote Space operator policy is not independently verified",
            }
        finally:
            try:
                client.close()
            except Exception:
                pass
