import unittest
from sophia_handshake import HandshakeError, HandshakeState, LocalHandshake


class LocalHandshakeTests(unittest.TestCase):
    def setUp(self):
        self.handshake = LocalHandshake()
        self.handshake.request_consent(
            origin="https://muse.ai",
            purpose="local avatar pose preview",
            capabilities=("avatar.pose.preview",),
        )

    def establish(self, now=1000):
        challenge = self.handshake.grant_consent(user_gesture=True, now_ms=now)
        session = self.handshake.complete_challenge(
            origin=challenge.origin, session_id=challenge.session_id,
            nonce=challenge.nonce, now_ms=now + 1,
        )
        return challenge, session

    def test_direct_user_gesture_and_single_use_challenge(self):
        with self.assertRaises(HandshakeError):
            self.handshake.grant_consent(user_gesture=False, now_ms=1000)
        challenge, session = self.establish()
        self.assertEqual(self.handshake.state, HandshakeState.ESTABLISHED)
        with self.assertRaises(HandshakeError):
            self.handshake.complete_challenge(origin=challenge.origin,
                session_id=challenge.session_id, nonce=challenge.nonce, now_ms=1002)

    def test_exact_origin_and_session_binding(self):
        challenge = self.handshake.grant_consent(user_gesture=True, now_ms=1000)
        with self.assertRaises(HandshakeError):
            self.handshake.complete_challenge(origin="https://evil.example",
                session_id=challenge.session_id, nonce=challenge.nonce, now_ms=1001)
        with self.assertRaises(HandshakeError):
            self.handshake.complete_challenge(origin=challenge.origin,
                session_id="wrong", nonce=challenge.nonce, now_ms=1001)

    def test_nonce_mismatch_and_expiry_fail_closed(self):
        challenge = self.handshake.grant_consent(user_gesture=True, now_ms=1000)
        with self.assertRaises(HandshakeError):
            self.handshake.complete_challenge(origin=challenge.origin,
                session_id=challenge.session_id, nonce="wrong", now_ms=1001)
        expired = LocalHandshake()
        expired.request_consent(origin="https://muse.ai", purpose="preview",
                                capabilities=("avatar.pose.preview",))
        challenge = expired.grant_consent(user_gesture=True, now_ms=1000)
        with self.assertRaises(HandshakeError):
            expired.complete_challenge(origin=challenge.origin,
                session_id=challenge.session_id, nonce=challenge.nonce,
                now_ms=challenge.expires_at_ms + 1)
        self.assertEqual(expired.state, HandshakeState.EXPIRED)

    def test_authorization_is_limited_to_consented_capability(self):
        _, session = self.establish()
        self.assertTrue(self.handshake.authorize(origin=session.origin,
            session_id=session.session_id, capability="avatar.pose.preview", now_ms=1002))
        with self.assertRaises(HandshakeError):
            self.handshake.authorize(origin=session.origin, session_id=session.session_id,
                capability="medical.records.read", now_ms=1002)

    def test_session_expiry_revokes_capabilities(self):
        _, session = self.establish()
        with self.assertRaises(HandshakeError):
            self.handshake.authorize(origin=session.origin, session_id=session.session_id,
                capability="avatar.pose.preview", now_ms=session.expires_at_ms + 1)
        self.assertEqual(self.handshake.state, HandshakeState.EXPIRED)

    def test_revoke_and_disconnect_clear_session(self):
        _, session = self.establish()
        self.handshake.revoke()
        self.assertEqual(self.handshake.state, HandshakeState.REVOKED)
        with self.assertRaises(HandshakeError):
            self.handshake.authorize(origin=session.origin, session_id=session.session_id,
                capability="avatar.pose.preview", now_ms=1002)
        self.handshake.request_consent(origin="https://muse.ai", purpose="preview",
                                       capabilities=("avatar.pose.preview",))
        _, session = self.establish()
        self.handshake.disconnect()
        self.assertEqual(self.handshake.state, HandshakeState.DISCONNECTED)

    def test_rejects_wildcard_opaque_and_non_loopback_http_origins(self):
        for origin in ("*", "null", "file:///tmp/page", "http://muse.ai", "https://muse.ai/path"):
            h = LocalHandshake()
            with self.assertRaises(HandshakeError):
                h.request_consent(origin=origin, purpose="preview",
                                  capabilities=("avatar.pose.preview",))
        h = LocalHandshake()
        h.request_consent(origin="http://127.0.0.1:18995", purpose="local bridge",
                          capabilities=("bridge.health.read",))

    def test_wildcard_capability_and_empty_scope_rejected(self):
        for capabilities in ((), ("*",), ("",)):
            h = LocalHandshake()
            with self.assertRaises(HandshakeError):
                h.request_consent(origin="https://muse.ai", purpose="preview",
                                  capabilities=capabilities)

    def test_restart_is_fail_closed_and_snapshot_never_exposes_nonce(self):
        _, session = self.establish()
        self.assertFalse(self.handshake.snapshot()["nonce_exposed"])
        restarted = LocalHandshake()
        self.assertEqual(restarted.state, HandshakeState.UNBOUND)
        with self.assertRaises(HandshakeError):
            restarted.authorize(origin=session.origin, session_id=session.session_id,
                capability="avatar.pose.preview", now_ms=1002)


if __name__ == "__main__":
    unittest.main()
