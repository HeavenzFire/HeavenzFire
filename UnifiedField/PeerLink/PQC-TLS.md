# PeerLink post-quantum transport profile

PeerLink's HTTPS transport can negotiate TLS 1.3 hybrid X25519MLKEM768 using
OpenSSL 3.5+ and a Node.js runtime exposing that TLS group (Node 24+ is the
supported baseline for this profile).

- Hub TLS server: minVersion=maxVersion=TLSv1.3 and ecdhCurve=X25519MLKEM768.
- Agent: sets Node's TLS default group to X25519MLKEM768 before making HTTPS
  requests, and refuses remote HTTPS if the runtime cannot advertise the group.
- Loopback HTTP remains permitted only for local development; it is not
  encrypted and is never an online deployment profile.
- No classical-only fallback is permitted for remote TLS in hybrid-required
  mode. Configure a separate, explicitly named compatibility profile only
  after a documented exception and time limit.

This provides hybrid key establishment for the TLS connection. It does not
make the TLS certificate signature post-quantum: PeerLink certificate
authentication remains classical until a separately deployed ML-DSA
certificate/identity scheme is implemented and interoperably verified.
The Python ML-DSA adapter in security/pqc is a primitive adapter, not yet a
PeerLink authentication protocol.

For the hybrid group semantics, see Node TLS documentation and RFC 10024.
