"""Local-only HAR filter/redactor for facebook.com/tr evidence.

Never sends requests. It emits only matching /tr entries and removes cookies,
authorization, query values, bodies, fragments, and unrelated browsing URLs.
Attribution: Zachary Dakota Hulse — HeavenzFire.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

__author__ = "Zachary Dakota Hulse — HeavenzFire"


def _safe_url(value: str) -> str:
    parsed = urlsplit(value)
    host = parsed.hostname or ""
    if parsed.username or parsed.password:
        netloc = host + ((":" + str(parsed.port)) if parsed.port else "")
    else:
        netloc = parsed.netloc
    query = urlencode([(key, "REDACTED") for key, _ in parse_qsl(parsed.query, keep_blank_values=True)])
    return urlunsplit((parsed.scheme, netloc, parsed.path, query, ""))


def _is_facebook_tr(url: str) -> bool:
    try:
        parsed = urlsplit(url)
        host = (parsed.hostname or "").lower()
        return (host == "facebook.com" or host.endswith(".facebook.com")) and parsed.path.rstrip("/").endswith("/tr")
    except ValueError:
        return False


def _redact_headers(headers: list[dict]) -> list[dict]:
    safe = {"content-type", "accept", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site"}
    result = []
    for header in headers or []:
        name = str(header.get("name", ""))
        value = str(header.get("value", ""))
        result.append({"name": name, "value": value if name.lower() in safe else "REDACTED"})
    return result


def redact_har(document: dict) -> tuple[dict, dict]:
    if not isinstance(document, dict) or not isinstance(document.get("log"), dict):
        raise ValueError("HAR must contain a log object")
    entries = document["log"].get("entries")
    if not isinstance(entries, list):
        raise ValueError("HAR log.entries must be a list")
    selected = []
    for original in entries:
        request = original.get("request", {})
        response = original.get("response", {})
        url = request.get("url", "")
        if not isinstance(url, str) or not _is_facebook_tr(url):
            continue
        entry = {
            "startedDateTime": original.get("startedDateTime"),
            "time": original.get("time"),
            "request": {
                "method": request.get("method"),
                "url": _safe_url(url),
                "httpVersion": request.get("httpVersion"),
                "headers": _redact_headers(request.get("headers", [])),
                "queryString": [{"name": item.get("name"), "value": "REDACTED"}
                                for item in request.get("queryString", [])],
                "cookies": [],
                "headersSize": request.get("headersSize"),
                "bodySize": request.get("bodySize"),
            },
            "response": {
                "status": response.get("status"),
                "statusText": response.get("statusText"),
                "httpVersion": response.get("httpVersion"),
                "headers": _redact_headers(response.get("headers", [])),
                "cookies": [],
                "content": {
                    "size": response.get("content", {}).get("size"),
                    "mimeType": response.get("content", {}).get("mimeType"),
                },
                "redirectURL": _safe_url(response.get("redirectURL", "")) if _is_facebook_tr(response.get("redirectURL", "")) else "",
                "headersSize": response.get("headersSize"),
                "bodySize": response.get("bodySize"),
            },
            "cache": {},
            "timings": original.get("timings", {}),
        }
        selected.append(entry)
    output = {
        "log": {
            "version": document["log"].get("version", "1.2"),
            "creator": {"name": "HeavenzFire local HAR redactor", "version": "1"},
            "entries": selected,
        }
    }
    manifest = {
        "schema": "heavenzfire.facebook-tr-evidence.v1",
        "filter": "facebook.com and subdomains; path ending /tr",
        "observed_tr_request_count": len(selected),
        "raw_har_sha256": None,
        "redacted_har_sha256": None,
        "redactions": [
            "only facebook.com/tr entries retained",
            "query values and fragments removed",
            "request and response cookie arrays removed",
            "authorization and all non-allowlisted header values redacted",
            "request postData and response body text omitted",
            "unrelated URLs and HAR page metadata omitted",
            "server IP and initiator stacks omitted",
        ],
        "interpretation": "A zero-entry result means no matching request was observed in this HAR capture only; it does not prove absence of telemetry or network egress.",
    }
    return output, manifest


def process_har(source: Path, destination: Path, manifest_path: Path) -> dict:
    raw = source.read_bytes()
    document = json.loads(raw.decode("utf-8"))
    redacted, manifest = redact_har(document)
    encoded = (json.dumps(redacted, sort_keys=True, indent=2) + "\n").encode("utf-8")
    destination.write_bytes(encoded)
    manifest["raw_har_sha256"] = hashlib.sha256(raw).hexdigest()
    manifest["redacted_har_sha256"] = hashlib.sha256(encoded).hexdigest()
    manifest_path.write_text(json.dumps(manifest, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Filter and redact local facebook.com/tr HAR entries.")
    parser.add_argument("input_har", type=Path)
    parser.add_argument("redacted_har", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    manifest = process_har(args.input_har, args.redacted_har, args.manifest)
    print(json.dumps(manifest, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
