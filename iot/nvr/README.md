# HeavenzFire Local Private NVR — IOT-19

Recording is denied unless Zach's owner-bound camera inventory, explicit camera-and-subject consent, and operator-confirmed encrypted storage are all present. Facial recognition, embeddings, identity matching, and biometric identification are prohibited. This is a policy-core prototype, not a deployed recorder: no RTSP/ONVIF ingest, camera discovery, UI, firewall enforcement, encryption implementation, or hardware validation is included.

Default retention is 7 days (configurable 1–365). The retention manager prunes expired regular files beneath a dedicated root and skips symlinks. Camera stream URLs require RTSP/RTSPS and literal private LAN IPs; URL-embedded credentials and public hosts are rejected. The egress helper is default-deny and only permits explicitly listed private camera IPs; it is not a firewall.

Before deployment: isolate on a dedicated VLAN/host, enforce OS firewall default-deny inbound/outbound with explicit local exceptions, verify no WAN packets using packet capture, use OS secret storage, encrypt recording volumes and test restore, disable camera cloud/P2P, obtain applicable consent, and test retention across backups. Never commit recordings, credentials, keys, face templates, or private addresses.

Run tests from repository root: python -m unittest iot.nvr.tests.test_core -v. Tests use synthetic metadata and temporary files only; they do not prove firewall, encryption, hardware, or legal compliance.
