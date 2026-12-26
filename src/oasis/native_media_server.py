"""Loopback-only HTTP adapter for OASIS native media generation."""
from __future__ import annotations
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from .native_media import MediaGenerationError, NativeMediaEngine

class LocalMediaServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    def __init__(self, output_dir, host="127.0.0.1", port=8798):
        if host not in ("127.0.0.1", "localhost", "::1"):
            raise ValueError("media server may bind only to loopback")
        self.output_dir = Path(output_dir).expanduser().resolve()
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.engine = NativeMediaEngine()
        super().__init__((host, port), MediaRequestHandler)

class MediaRequestHandler(BaseHTTPRequestHandler):
    server: LocalMediaServer
    def log_message(self, fmt, *args):
        return
    def _reply(self, status, payload, origin=None):
        body = json.dumps(payload, sort_keys=True).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)
    def _origin_allowed(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        parsed = urlparse(origin)
        return parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost", "::1") and parsed.port == self.server.server_port
    def _host_allowed(self):
        parsed = urlparse("http://" + (self.headers.get("Host") or ""))
        return parsed.hostname in ("127.0.0.1", "localhost", "::1") and parsed.port in (None, self.server.server_port)
    def do_OPTIONS(self):
        if not self._host_allowed() or not self._origin_allowed() or self.headers.get("Access-Control-Request-Method") != "POST":
            return self._reply(403, {"ok": False, "error": "preflight_not_allowed"})
        self.send_response(204)
        origin = self.headers.get("Origin")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-HeavenzFire-Consent")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
    def do_GET(self):
        if not self._host_allowed() or not self._origin_allowed():
            return self._reply(403, {"ok": False, "error": "origin_or_host_not_allowed"})
        if self.path != "/health":
            return self._reply(404, {"ok": False, "error": "not_found"})
        return self._reply(200, {"ok": True, "service": "heavenzfire-oasis-native-media",
            "mode": "local-procedural", "network_access": False, "telemetry": False,
            "model": self.server.engine.VERSION}, self.headers.get("Origin"))
    def do_POST(self):
        if not self._host_allowed() or not self._origin_allowed():
            return self._reply(403, {"ok": False, "error": "origin_or_host_not_allowed"})
        if self.headers.get("X-HeavenzFire-Consent") != "yes":
            return self._reply(403, {"ok": False, "error": "explicit_consent_required"})
        if self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json":
            return self._reply(415, {"ok": False, "error": "application_json_required"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 1 <= length <= 8192:
                raise ValueError("request body must be 1..8192 bytes")
            body = json.loads(self.rfile.read(length))
            prompt, seed = body.get("prompt"), body.get("seed", 0)
            width, height = body.get("width", 128), body.get("height", 128)
            if self.path == "/generate/image":
                result = self.server.engine.generate_image(prompt, self.server.output_dir / "generated.png",
                    seed=seed, width=width, height=height)
                result["path"] = "generated.png"
            elif self.path == "/generate/video":
                result = self.server.engine.generate_video(prompt, self.server.output_dir / "video",
                    seed=seed, width=width, height=height, fps=body.get("fps", 6),
                    duration=body.get("duration", 2.), frames=body.get("frames"))
                result["gif"] = "video/animation.gif"
                result["frames"] = ["video/" + Path(name).name for name in result["frames"]]
            else:
                return self._reply(404, {"ok": False, "error": "not_found"})
            return self._reply(200, {"ok": True, "result": result}, self.headers.get("Origin"))
        except (ValueError, TypeError, KeyError, MediaGenerationError, json.JSONDecodeError) as exc:
            return self._reply(400, {"ok": False, "error": str(exc)})

def serve(output_dir, host="127.0.0.1", port=8798):
    server = LocalMediaServer(output_dir, host, port)
    try:
        server.serve_forever()
    finally:
        server.server_close()
