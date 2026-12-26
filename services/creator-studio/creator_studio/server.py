"""Loopback-only standard-library HTTP API."""
from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address
from urllib.parse import unquote, urlsplit

from .core import CreatorStudio, StudioError


class CreatorStudioHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, handler, studio: CreatorStudio):
        host = address[0]
        if not ip_address(host).is_loopback:
            raise ValueError("creator studio server must bind to loopback")
        self.studio = studio
        super().__init__(address, handler)


def handler_for(studio: CreatorStudio):
    class Handler(BaseHTTPRequestHandler):
        server_version = "HeavenzFireCreatorStudio/1"
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            return  # No request logging: prompts and local paths stay out of logs.

        def _send(self, status: int, payload: bytes, content_type: str = "application/json"):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)

        def _json(self, status: int, value):
            self._send(status, json.dumps(value, sort_keys=True, separators=(",", ":")).encode(), "application/json")

        def _local_host(self):
            host = self.headers.get("Host", "")
            hostname = urlsplit("//" + host).hostname
            if not hostname:
                return False
            if hostname.lower() == "localhost":
                return True
            try:
                return ip_address(hostname).is_loopback
            except ValueError:
                return False

        def _body(self):
            if self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json":
                raise ValueError("content_type_invalid")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                raise ValueError("content_length_invalid")
            if length < 1 or length > 1_048_576:
                raise ValueError("request_size_invalid")
            raw = self.rfile.read(length)
            try:
                value = json.loads(raw)
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ValueError("json_invalid") from exc
            if not isinstance(value, dict):
                raise ValueError("json_object_required")
            return value

        def do_GET(self):
            if not self._local_host():
                return self._json(403, {"error": "host_not_loopback"})
            path = urlsplit(self.path).path
            if path == "/v1/status":
                return self._json(200, studio.status())
            if path.startswith("/v1/jobs/"):
                job_id = unquote(path[len("/v1/jobs/"):])
                try:
                    return self._json(200, studio.get(job_id).as_dict())
                except KeyError:
                    return self._json(404, {"error": "job_not_found"})
            if path.startswith("/v1/artifacts/"):
                job_id = unquote(path[len("/v1/artifacts/"):])
                try:
                    data, media = studio.artifact(job_id)
                    return self._send(200, data, media)
                except KeyError:
                    return self._json(404, {"error": "job_not_found"})
                except StudioError as exc:
                    return self._json(409, {"error": str(exc)})
            return self._json(404, {"error": "route_not_found"})

        def do_POST(self):
            if not self._local_host():
                return self._json(403, {"error": "host_not_loopback"})
            path = urlsplit(self.path).path
            try:
                body = self._body()
                if path == "/v1/jobs":
                    job = studio.submit(body.get("media_type"), body.get("prompt"),
                                        body.get("idempotency_key") or __import__("uuid").uuid4().hex,
                                        body.get("provider_id"), body.get("config"))
                    return self._json(202, job.as_dict())
                if path.startswith("/v1/jobs/") and path.endswith("/run"):
                    job_id = unquote(path[len("/v1/jobs/"):-len("/run")].strip("/"))
                    job = studio.run(job_id)
                    return self._json(200, job.as_dict())
                return self._json(404, {"error": "route_not_found"})
            except KeyError:
                return self._json(404, {"error": "job_not_found"})
            except (ValueError, StudioError) as exc:
                code = str(exc) or "request_invalid"
                return self._json(400, {"error": code})

    return Handler


def serve(studio: CreatorStudio, host: str = "127.0.0.1", port: int = 8765):
    server = CreatorStudioHTTPServer((host, port), handler_for(studio), studio)
    server.serve_forever()
