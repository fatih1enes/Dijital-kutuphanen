"""Authentication and authorization functions."""

import functools
import ipaddress
import os
import secrets
import threading
import time
import uuid
from typing import Any

from fastapi import HTTPException, Request, WebSocket
from fastapi.responses import JSONResponse

from app.constants import (
    ALLOWED_ORIGINS as DEFAULT_ALLOWED_ORIGINS,
)
from app.constants import (
    AUTH_COOKIE_NAME,
    COOKIE_SECURE,
    LOGIN_LOCK_SECONDS,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_WINDOW_SECONDS,
)

# Global auth state
_auth_lock = threading.Lock()
_TOKEN_TTL = 60 * 60 * 24 * 7  # 7 days
AUTH_STATE: dict[str, Any] = {
    "boot_id": uuid.uuid4().hex,
    "valid_tokens": {},  # token -> expiry_timestamp
    "attempts": {},
}

ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "").strip()
ACCESS_PASSWORD = os.environ.get("ACCESS_PASSWORD", "").strip()
ALLOW_UNPROTECTED_REMOTE_ACCESS = os.environ.get(
    "ALLOW_UNPROTECTED_REMOTE_ACCESS", ""
).strip().lower() in ("true", "1", "yes")


def _get_access_password() -> str:
    """Get active access password from env, config or module variable."""
    env_pwd = os.environ.get("ACCESS_PASSWORD", "").strip()
    if env_pwd:
        return env_pwd
    try:
        from app.config import load_config

        cfg = load_config()
        cfg_pwd = str(cfg.get("access_password") or "").strip()
        if cfg_pwd:
            return cfg_pwd
    except Exception as e:
        import logging

        logging.debug("Could not read access_password from config: %s", e)
    return ACCESS_PASSWORD.strip()


def _is_unprotected_remote_allowed() -> bool:
    """Check if unprotected remote access is explicitly permitted."""
    return os.environ.get("ALLOW_UNPROTECTED_REMOTE_ACCESS", "").strip().lower() in (
        "true",
        "1",
        "yes",
    )


DEFAULT_TRUSTED_PROXY_IPS = "127.0.0.1,::1"
_PROXY_FORWARDED_HEADERS = (
    "x-forwarded-for",
    "forwarded",
    "x-real-ip",
    "x-forwarded-host",
    "x-forwarded-proto",
)


def _is_local_host(host: str | None) -> bool:
    """Check if host is localhost."""
    return (host or "") in ("127.0.0.1", "::1", "localhost", "testclient")


def _is_trust_proxy_enabled() -> bool:
    """Check if TRUST_PROXY is enabled in environment."""
    return os.environ.get("TRUST_PROXY", "0").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _normalize_ip_obj(
    raw_host: str | None,
) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Parse an IP literal (stripping IPv6 brackets/ports and mapping IPv4-mapped IPv6)."""
    candidate = str(raw_host or "").strip()
    if not candidate:
        return None
    if candidate.startswith("["):
        end_idx = candidate.find("]")
        if end_idx == -1:
            return None
        candidate = candidate[1:end_idx]
    elif candidate.count(":") == 1 and "." in candidate:
        candidate = candidate.split(":", 1)[0]
    try:
        ip_obj = ipaddress.ip_address(candidate)
    except ValueError:
        return None
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        return ip_obj.ipv4_mapped
    return ip_obj


@functools.lru_cache(maxsize=16)
def _parse_trusted_proxy_specs(
    raw_spec: str,
) -> tuple[
    tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...],
    frozenset[str],
]:
    """Parse comma-separated trusted proxy IPs, CIDRs, or hostnames."""
    effective = raw_spec.strip() or DEFAULT_TRUSTED_PROXY_IPS
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    hostnames: set[str] = set()
    for item in effective.split(","):
        token = item.strip()
        if not token:
            continue
        if token.startswith("[") and token.endswith("]"):
            token = token[1:-1]
        try:
            net = ipaddress.ip_network(token, strict=False)
            if (
                isinstance(net, ipaddress.IPv6Network)
                and net.network_address.ipv4_mapped is not None
                and net.prefixlen >= 96
            ):
                mapped_prefix = net.prefixlen - 96
                net = ipaddress.ip_network(
                    f"{net.network_address.ipv4_mapped}/{mapped_prefix}", strict=False
                )
            networks.append(net)
        except ValueError:
            hostnames.add(token.lower())
    return tuple(networks), frozenset(hostnames)


def _is_trusted_proxy_host(host: str | None, raw_spec: str | None = None) -> bool:
    """Return True if peer host matches configured TRUSTED_PROXY_IPS."""
    cleaned = str(host or "").strip()
    if not cleaned:
        return False
    spec = raw_spec if raw_spec is not None else os.environ.get("TRUSTED_PROXY_IPS", "")
    networks, hostnames = _parse_trusted_proxy_specs(spec)
    ip_obj = _normalize_ip_obj(cleaned)
    if ip_obj is not None:
        return any(ip_obj.version == net.version and ip_obj in net for net in networks)
    return cleaned.lower() in hostnames


def _has_proxy_forwarding_headers(headers: Any) -> bool:
    """Return True if standard reverse-proxy forwarding headers are present on request."""
    if not headers:
        return False
    return any(str(headers.get(h) or "").strip() for h in _PROXY_FORWARDED_HEADERS)


def _resolve_forwarded_client_ip(
    forwarded_header: str | None, raw_spec: str | None = None
) -> str | None:
    """Resolve client IP from X-Forwarded-For scanning right-to-left past trusted proxies."""
    raw_xff = str(forwarded_header or "").strip()
    if not raw_xff:
        return None
    hops = [part.strip() for part in raw_xff.split(",") if part.strip()]
    if not hops:
        return None
    last_trusted: str | None = None
    for hop in reversed(hops):
        ip_obj = _normalize_ip_obj(hop)
        if ip_obj is None:
            return None
        ip_str = str(ip_obj)
        if _is_trusted_proxy_host(ip_str, raw_spec=raw_spec):
            last_trusted = ip_str
            continue
        return ip_str
    return last_trusted


def _is_local_request(request: Request | WebSocket) -> bool:
    """Check if request physically originates from direct localhost socket (never via proxy).

    The address must be a local one too: a website can point its own name at 127.0.0.1
    (DNS rebinding), and the reader's browser would then fetch the library on its behalf.
    """
    if not request.client or not request.client.host:
        return False
    if not _is_local_host(request.client.host):
        return False
    host = request.headers.get("host")
    if host and not _is_host_private_or_local(_extract_host_name(host)):
        return False
    if _is_trust_proxy_enabled():
        if _is_trusted_proxy_host(request.client.host) or _has_proxy_forwarding_headers(
            request.headers
        ):
            return False
    return True


def _get_boot_id() -> str:
    """Get current boot ID."""
    with _auth_lock:
        return str(AUTH_STATE.get("boot_id") or "")


def _get_client_host(request: Request) -> str:
    """Get client host, resolving X-Forwarded-For right-to-left only from TRUSTED_PROXY_IPS."""
    if not request.client or not request.client.host:
        return "unknown"
    peer_host = str(request.client.host)
    if _is_trust_proxy_enabled() and _is_trusted_proxy_host(peer_host):
        resolved = _resolve_forwarded_client_ip(request.headers.get("x-forwarded-for"))
        if resolved:
            return resolved
    return peer_host


def _prune_attempts(times: list[float], now_ts: float) -> list[float]:
    """Prune old login attempts."""
    return [t for t in times if now_ts - t <= LOGIN_WINDOW_SECONDS]


def _is_login_locked(client_host: str, now_ts: float) -> bool:
    """Check if login is locked for client."""
    with _auth_lock:
        state = AUTH_STATE["attempts"].get(client_host)
        if not state:
            return False
        lock_until = float(state.get("lock_until") or 0)
        return now_ts < lock_until


def _register_login_failure(client_host: str, now_ts: float) -> None:
    """Register a failed login attempt."""
    with _auth_lock:
        state = AUTH_STATE["attempts"].setdefault(client_host, {"times": [], "lock_until": 0})
        times = _prune_attempts(state.get("times", []), now_ts)
        times.append(now_ts)
        state["times"] = times
        if len(times) >= LOGIN_MAX_ATTEMPTS:
            state["lock_until"] = now_ts + LOGIN_LOCK_SECONDS


def _clear_login_attempts(client_host: str) -> None:
    """Clear login attempts for client."""
    with _auth_lock:
        AUTH_STATE["attempts"].pop(client_host, None)


def _remaining_lock_seconds(client_host: str, now_ts: float) -> int:
    """Get remaining lock seconds."""
    with _auth_lock:
        state = AUTH_STATE["attempts"].get(client_host) or {}
        lock_until = float(state.get("lock_until") or 0)
        return max(0, int(lock_until - now_ts))


def _rotate_auth_boot_id() -> None:
    """Rotate auth boot ID."""
    with _auth_lock:
        AUTH_STATE["boot_id"] = uuid.uuid4().hex
        AUTH_STATE["valid_tokens"].clear()
        AUTH_STATE["attempts"].clear()


def _cleanup_expired_tokens() -> None:
    """Remove expired tokens."""
    with _auth_lock:
        now = time.time()
        expired = [t for t, exp in AUTH_STATE["valid_tokens"].items() if now > exp]
        for t in expired:
            AUTH_STATE["valid_tokens"].pop(t, None)


def _normalized_origin(origin: str) -> str:
    """Normalize origin string."""
    return str(origin or "").strip().rstrip("/").lower()


def _is_matching_host(normalized: str, host: str) -> bool:
    """Check if normalized origin matches host under standard web schemes without hardcoded cleartext URLs."""
    scheme, sep, netloc = normalized.partition("://")
    return bool(sep) and netloc == host.lower() and scheme in ("http", "https")


def _is_host_private_or_local(host_name: str) -> bool:
    """Determine if a given hostname is loopback, RFC-reserved local/mDNS LAN, or private IP."""
    lowered = str(host_name or "").strip().lower()
    if _is_local_host(lowered) or lowered in ("0.0.0.0", "test"):  # nosec B104
        return True
    if lowered.endswith((".local", ".lan", ".home.arpa", ".localhost")):
        return True
    try:
        ip = ipaddress.ip_address(lowered)
        return ip.is_private or ip.is_loopback
    except ValueError:
        return False


def _extract_host_name(host: str) -> str:
    """Extract host name from Host header, stripping ports and IPv6 brackets."""
    if host.startswith("[") and "]" in host:
        return host[1 : host.index("]")]
    if ":" in host:
        return host.split(":")[0].strip()
    return host


def _is_allowed_origin(
    origin: str,
    request: Request | WebSocket | None = None,
    allowed_origins: Any = None,
    **kwargs: Any,
) -> bool:
    """Check if origin is allowed."""
    if allowed_origins is None:
        allowed_origins = kwargs.get("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    normalized = _normalized_origin(origin)
    if not normalized:
        return False

    if normalized in {_normalized_origin(item) for item in allowed_origins}:
        return True

    if request:
        host = request.headers.get("host")
        if host:
            host_name = _extract_host_name(host)
            if _is_host_private_or_local(host_name) and _is_matching_host(normalized, host):
                return True
    return False


def _ensure_safe_request_origin(
    request: Request, allowed_origins: Any = None, **kwargs: Any
) -> None:
    """Ensure request has safe origin."""
    if allowed_origins is None:
        allowed_origins = kwargs.get("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    origin = request.headers.get("Origin", "").strip()
    if origin:
        if not _is_allowed_origin(origin, request, allowed_origins):
            raise HTTPException(status_code=403, detail="Invalid origin")
        return

    # If Origin header is not present on state-changing requests, check Referer if available
    referer = request.headers.get("Referer", "").strip()
    if referer:
        from urllib.parse import urlparse

        ref_parsed = urlparse(referer)
        ref_origin = f"{ref_parsed.scheme}://{ref_parsed.netloc}"
        if not _is_allowed_origin(ref_origin, request, allowed_origins):
            raise HTTPException(status_code=403, detail="Invalid referer origin")


def _safe_compare_secret(a: str | None, b: str | None) -> bool:
    """Constant-time secret comparison supporting full UTF-8/Turkish characters without TypeError."""
    if a is None or b is None:
        return False
    return secrets.compare_digest(str(a).encode("utf-8"), str(b).encode("utf-8"))


def _is_session_authenticated(request: Request) -> bool:
    """Check if session is authenticated."""
    token = request.cookies.get(AUTH_COOKIE_NAME)
    if token:
        with _auth_lock:
            if token in AUTH_STATE["valid_tokens"]:
                if time.time() <= AUTH_STATE["valid_tokens"][token]:
                    return True
                else:
                    AUTH_STATE["valid_tokens"].pop(token, None)
    try:
        boot_id = _get_boot_id()
        is_auth = bool(request.session.get("authenticated"))
        session_boot_id = str(request.session.get("boot_id") or "")
        return is_auth and _safe_compare_secret(session_boot_id, boot_id)
    except Exception:
        return False


def _is_access_allowed(request: Request) -> bool:
    """Check if access is allowed."""
    if _is_local_request(request):
        return True
    if _is_session_authenticated(request):
        return True
    password = _get_access_password()
    if not password:
        return _is_unprotected_remote_allowed()
    return False


def _ensure_authorized(
    request: Request,
    allow_local: bool = True,
    allowed_origins: Any = None,
    **kwargs: Any,
) -> None:
    """Ensure request is authorized."""
    if allowed_origins is None:
        allowed_origins = kwargs.get("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    _ensure_safe_request_origin(request, allowed_origins)
    if allow_local and _is_local_request(request):
        return
    if _is_session_authenticated(request):
        return
    admin_token = os.environ.get("ADMIN_TOKEN", ADMIN_TOKEN).strip()
    if admin_token:
        provided = request.headers.get("X-Admin-Token", "").strip()
        if provided and _safe_compare_secret(provided, admin_token):
            return
    if not _get_access_password() and _is_unprotected_remote_allowed():
        return
    raise HTTPException(status_code=403, detail="Unauthorized")


def _set_session_authenticated(request: Request, value: bool) -> None:
    """Set session authentication status."""
    try:
        request.session["authenticated"] = bool(value)
        request.session["boot_id"] = _get_boot_id() if value else ""
    except Exception as e:
        import logging

        logging.debug("Could not update request.session authentication state: %s", e)


def _auth_success_response() -> JSONResponse:
    """Return successful authentication response."""
    token = secrets.token_hex(32)
    _cleanup_expired_tokens()
    with _auth_lock:
        AUTH_STATE["valid_tokens"][token] = time.time() + _TOKEN_TTL

    resp = JSONResponse({"status": "ok"})
    resp.set_cookie(
        key=AUTH_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
        max_age=60 * 60 * 24 * 7,
    )
    return resp
