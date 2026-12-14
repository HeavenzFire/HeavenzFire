"""Optional WebRTC peer construction with privacy-preserving defaults."""
from __future__ import annotations


async def create_peer_connection(*, ice_servers: tuple = ()):
    """Create an aiortc RTCPeerConnection.

    Empty ICE configuration is the default: no public STUN/TURN services are
    contacted. Supplying ICE servers is an explicit online-network decision.
    The caller owns media capture, SDP signaling, authentication, and consent.
    """
    try:
        from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection
    except ImportError as exc:
        raise RuntimeError("Install optional dependency: pip install .[webrtc]") from exc

    parsed_servers = []
    for server in ice_servers:
        if not isinstance(server, dict) or not isinstance(server.get("urls"), (str, list, tuple)):
            raise ValueError("Each ICE server must be a dict with a urls string or list")
        parsed_servers.append(RTCIceServer(
            urls=server["urls"],
            username=server.get("username"),
            credential=server.get("credential"),
        ))
    return RTCPeerConnection(RTCConfiguration(iceServers=parsed_servers))
