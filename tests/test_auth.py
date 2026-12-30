import time
from unittest.mock import patch

import pytest

from app.auth import (
    AUTH_STATE,
    _clear_login_attempts,
    _is_local_host,
    _is_login_locked,
    _register_login_failure,
    _remaining_lock_seconds,
)


class TestLocalRequestDetection:
    """Test local request detection."""

    def test_is_local_host_localhost(self):
        """Test localhost detection."""
        assert _is_local_host("localhost")
        assert _is_local_host("127.0.0.1")
        assert _is_local_host("::1")

    def test_is_local_host_remote(self):
        """Test remote host detection."""
        assert not _is_local_host("192.168.1.1")
        assert not _is_local_host("8.8.8.8")
        assert not _is_local_host("")

    def test_is_local_host_none(self):
        """Test None handling."""
        assert not _is_local_host(None)


class TestLoginAttemptTracking:
    """Test login attempt tracking and rate limiting."""

    def setup_method(self):
        """Clear attempt state before each test."""
        AUTH_STATE["attempts"].clear()

    def test_register_login_failure(self):
        """Test registering failed login attempts."""
        client_host = "192.168.1.1"
        _register_login_failure(client_host, time.time())

        assert client_host in AUTH_STATE["attempts"]
        assert len(AUTH_STATE["attempts"][client_host]["times"]) == 1

    def test_multiple_login_failures(self):
        """Test multiple failed login attempts."""
        client_host = "192.168.1.1"
        now = time.time()

        for _ in range(3):
            _register_login_failure(client_host, now)

        assert len(AUTH_STATE["attempts"][client_host]["times"]) == 3

    def test_login_lock_after_max_attempts(self):
        """Test that account locks after max attempts."""
        client_host = "192.168.1.1"
        now = time.time()

        # Register max attempts
        for _ in range(5):
            _register_login_failure(client_host, now)

        # Should be locked
        assert _is_login_locked(client_host, now)

    def test_login_not_locked_before_max_attempts(self):
        """Test that account is not locked before max attempts."""
        client_host = "192.168.1.1"
        now = time.time()

        # Register less than max attempts
        for _ in range(3):
            _register_login_failure(client_host, now)

        # Should not be locked
        assert not _is_login_locked(client_host, now)

    def test_lock_expires_after_timeout(self):
        """Test that lock expires after timeout period."""
        client_host = "192.168.1.1"
        now = time.time()

        # Register max attempts
        for _ in range(5):
            _register_login_failure(client_host, now)

        # Should be locked immediately
        assert _is_login_locked(client_host, now)

        # Should not be locked after timeout (600 seconds)
        future_time = now + 700
        assert not _is_login_locked(client_host, future_time)

    def test_clear_login_attempts(self):
        """Test clearing login attempts."""
        client_host = "192.168.1.1"
        now = time.time()

        _register_login_failure(client_host, now)
        assert client_host in AUTH_STATE["attempts"]

        _clear_login_attempts(client_host)
        assert client_host not in AUTH_STATE["attempts"]

    def test_remaining_lock_seconds(self):
        """Test remaining lock seconds calculation."""
        client_host = "192.168.1.1"
        now = time.time()

        # Register max attempts
        for _ in range(5):
            _register_login_failure(client_host, now)

        remaining = _remaining_lock_seconds(client_host, now)
        assert remaining > 0
        assert remaining <= 600  # Max lock seconds


class TestOriginValidation:
    """Test origin validation for CSRF protection."""

    def test_normalize_origin(self):
        """Test origin normalization."""
        from app.auth import _normalized_origin

        assert _normalized_origin("http://localhost:8000") == "http://localhost:8000"
        assert _normalized_origin("http://localhost:8000/") == "http://localhost:8000"
        assert _normalized_origin("  HTTP://LOCALHOST:8000  ") == "http://localhost:8000"


class TestLoginEndpointRateLimiting:
    """Test rate limiting and brute-force protection on /api/auth/login."""

    @pytest.mark.asyncio
    async def test_login_brute_force_lock(self, async_client):
        """Five failed attempts should trigger 429 lock."""
        from app.auth import _clear_login_attempts

        # Clean state for test client host
        _clear_login_attempts("testclient")

        with (
            patch("app.auth._get_access_password", return_value="SecretPass123!"),
            patch("app.auth._is_local_request", return_value=False),
        ):
            # 5 consecutive failed attempts
            for i in range(5):
                res = await async_client.post("/api/auth/login", json={"password": "WrongPassword"})
                assert res.status_code == 401, f"Attempt {i + 1} should return 401"

            # 6th attempt must be locked out with 429
            locked_res = await async_client.post(
                "/api/auth/login", json={"password": "SecretPass123!"}
            )
            assert locked_res.status_code == 429
            assert "Çok fazla" in locked_res.json()["detail"]

        _clear_login_attempts("testclient")


class TestTrustedProxySecurity:
    """Tests for TRUSTED_PROXY_IPS, right-to-left X-Forwarded-For, and proxied local bypass protection."""

    @staticmethod
    def _make_request(
        client_host: str,
        headers: dict[str, str] | None = None,
        path: str = "/api/books",
    ):
        from fastapi import Request

        raw_headers = [(b"host", b"localhost:8000")]
        for k, v in (headers or {}).items():
            raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
        scope = {
            "type": "http",
            "method": "GET",
            "path": path,
            "headers": raw_headers,
            "client": (client_host, 50000),
            "session": {},
        }
        return Request(scope)

    def test_trusted_proxy_spoofed_loopback_xff_does_not_grant_local_access(self, monkeypatch):
        """Scenario (i): Attacker sending X-Forwarded-For: 127.0.0.1 behind a local proxy must not bypass auth."""
        from app.auth import _get_client_host, _is_access_allowed, _is_local_request

        monkeypatch.setenv("TRUST_PROXY", "true")
        monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1")
        monkeypatch.setenv("ACCESS_PASSWORD", "StrongPassword123!")

        spoofed_req = self._make_request(
            client_host="127.0.0.1",
            headers={"X-Forwarded-For": "127.0.0.1, 203.0.113.55"},
        )
        assert _is_local_request(spoofed_req) is False
        assert _is_access_allowed(spoofed_req) is False
        assert _get_client_host(spoofed_req) == "203.0.113.55"

        # Even if X-Forwarded-For legitimately reports 127.0.0.1 through a proxy, it must not get passwordless local access
        proxied_loopback = self._make_request(
            client_host="127.0.0.1",
            headers={"X-Forwarded-For": "127.0.0.1"},
        )
        assert _is_local_request(proxied_loopback) is False
        assert _is_access_allowed(proxied_loopback) is False

    @pytest.mark.asyncio
    async def test_docker_bridge_trusted_proxy_isolates_distinct_client_ips_in_rate_limiter(
        self, monkeypatch
    ):
        """Scenario (ii): Distinct clients behind a Docker bridge proxy must not share a single rate-limit bucket."""
        import httpx2

        from app.auth import AUTH_STATE
        from app.main import app as fastapi_app

        AUTH_STATE["attempts"].clear()
        monkeypatch.setenv("TRUST_PROXY", "true")
        monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1,172.16.0.0/12")
        monkeypatch.setenv("ACCESS_PASSWORD", "CorrectPassword123!")

        transport = httpx2.ASGITransport(app=fastapi_app, client=("172.18.0.2", 50000))
        async with httpx2.AsyncClient(
            transport=transport,
            base_url="http://localhost:8000",
            headers={"Origin": "http://localhost:8000"},
        ) as client:
            for i in range(5):
                res = await client.post(
                    "/api/auth/login",
                    json={"password": "WrongPassword"},
                    headers={"X-Forwarded-For": "198.51.100.10"},
                )
                assert res.status_code == 401, f"Attacker attempt {i + 1} should return 401"

            attacker_locked = await client.post(
                "/api/auth/login",
                json={"password": "WrongPassword"},
                headers={"X-Forwarded-For": "198.51.100.10"},
            )
            assert attacker_locked.status_code == 429

            legit_res = await client.post(
                "/api/auth/login",
                json={"password": "CorrectPassword123!"},
                headers={"X-Forwarded-For": "203.0.113.20"},
            )
            assert legit_res.status_code == 200

        AUTH_STATE["attempts"].clear()

    def test_untrusted_peer_cannot_spoof_xff_even_when_trust_proxy_enabled(self, monkeypatch):
        """Requests from peers outside TRUSTED_PROXY_IPS must ignore X-Forwarded-For."""
        from app.auth import _get_client_host

        monkeypatch.setenv("TRUST_PROXY", "true")
        monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1")

        req = self._make_request(
            client_host="192.168.1.99",
            headers={"X-Forwarded-For": "8.8.8.8"},
        )
        assert _get_client_host(req) == "192.168.1.99"

    def test_multi_hop_trusted_proxies_scanned_right_to_left(self, monkeypatch):
        """Multi-hop X-Forwarded-For must be scanned right-to-left and stop at first untrusted hop."""
        from app.auth import _get_client_host

        monkeypatch.setenv("TRUST_PROXY", "true")
        monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,172.16.0.0/12,10.0.0.5")

        req = self._make_request(
            client_host="172.18.0.2",
            headers={"X-Forwarded-For": "1.1.1.1, 198.51.100.42, 10.0.0.5"},
        )
        assert _get_client_host(req) == "198.51.100.42"

    def test_websocket_via_trusted_proxy_never_gets_passwordless_local_bypass(self, monkeypatch):
        """WebSocket via trusted proxy must not get passwordless local bypass even when XFF starts with 127.0.0.1."""
        from starlette.websockets import WebSocket

        from app.auth import _is_local_request

        monkeypatch.setenv("TRUST_PROXY", "true")
        monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1,::1")

        scope = {
            "type": "websocket",
            "path": "/ws",
            "headers": [
                (b"host", b"localhost:8000"),
                (b"x-forwarded-for", b"127.0.0.1, 203.0.113.55"),
            ],
            "client": ("127.0.0.1", 50000),
        }

        async def _noop_recv():
            return {"type": "websocket.disconnect"}

        async def _noop_send(_msg):
            return None

        ws = WebSocket(scope, receive=_noop_recv, send=_noop_send)
        assert _is_local_request(ws) is False


class TestWebsitePointedAtThisComputer:
    """DNS rebinding: a website gives its own name the address 127.0.0.1."""

    @staticmethod
    def _client(host: str):
        from fastapi.testclient import TestClient

        from app.main import app

        return TestClient(app, base_url=f"http://{host}", client=("127.0.0.1", 50000))

    @pytest.mark.parametrize("path", ["/api/books", "/api/settings", "/api/stats", "/opds"])
    def test_it_cannot_read_the_library(self, path, monkeypatch):
        monkeypatch.delenv("ALLOW_UNPROTECTED_REMOTE_ACCESS", raising=False)
        with patch("app.auth._get_access_password", return_value=""):
            with self._client("baska-site.example:8000") as website:
                assert website.get(path).status_code in (401, 403)

    def test_it_cannot_listen_to_live_updates(self, monkeypatch):
        from starlette.websockets import WebSocketDisconnect

        monkeypatch.delenv("ALLOW_UNPROTECTED_REMOTE_ACCESS", raising=False)
        with patch("app.main._get_access_password", return_value=""):
            with self._client("localhost:8000") as browser:
                with browser.websocket_connect("ws://localhost:8000/ws"):
                    pass
                with (
                    pytest.raises(WebSocketDisconnect),
                    browser.websocket_connect("ws://baska-site.example:8000/ws"),
                ):
                    pass

    @pytest.mark.parametrize("host", ["localhost:8000", "127.0.0.1:8000", "[::1]:8000"])
    def test_the_reader_still_needs_no_password(self, host):
        with self._client(host) as reader:
            assert reader.get("/api/books").status_code == 200
