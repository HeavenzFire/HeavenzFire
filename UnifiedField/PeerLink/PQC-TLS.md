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

This provides hybrid key establishment for the TLS connection. TLS certificate
signatures remain classical. PeerLink additionally requires a separate ML-DSA-65
proof-of-possession at peer registration, checked against a pre-provisioned
trust registry. This protects the application enrollment handshake with a PQ
signature without pretending the X.509 certificate itself is PQ-signed.

## ML-DSA peer enrollment

Generate a local identity with Node 24+ (set the passphrase through a protected local secret store first):

~~~powershell
$env:HF_PEERLINK_MLDSA_PASSPHRASE = (Read-SecretFromYourLocalSecretStore)
node .\UnifiedField\PeerLink\peerlink-pqc-keygen.cjs zdh-peer-01 C:\SecureKeys\zdh-peer-01-private.pem C:\SecureKeys\zdh-peer-01-public.pem
~~~

- Hub: set `HF_PEERLINK_PQ_TRUST_FILE` to a local JSON file mapping peer IDs to
  `{ "key_id": "...", "public_key_pem": "-----BEGIN PUBLIC KEY-----..." }`.
  This registry is pre-provisioned out-of-band; a peer cannot enroll its own
  untrusted key merely by presenting a bearer token.
- Agent: set `HF_PEERLINK_MLDSA_PRIVATE_KEY` to an encrypted PKCS8 PEM file,
  `HF_PEERLINK_MLDSA_PASSPHRASE` from a local secret store, and
  `HF_PEERLINK_MLDSA_KEY_ID` to the registry key ID.
- Registration proof signs the canonical domain-separated transcript:
  protocol version, peer ID, client nonce and sorted capability list.
- Hybrid-required hubs refuse to start without a non-empty trust registry and
  reject registrations with missing, altered, untrusted or invalid ML-DSA-65
  proofs. No signature downgrade is permitted.
- Private key bytes and passphrases are never sent to the hub or written to the
  PeerLink event journal.

The Python provider adapter remains available for other UnifiedField services;
PeerLink uses Node/OpenSSL's native ML-DSA-65 implementation for the registration
proof so its transport and identity gate share the same runtime.

For the hybrid group semantics, see Node TLS documentation and RFC 10024.
