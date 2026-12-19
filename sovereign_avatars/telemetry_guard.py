"""Local-only URL policy. No cloud fallback is permitted."""
from urllib.parse import urlparse

ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}

def require_local_endpoint(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError("non-local endpoint rejected; cloud fallback is disabled")
    if parsed.username or parsed.password:
        raise ValueError("credentials in endpoint URLs are prohibited")
    return url
