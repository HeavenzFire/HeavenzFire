"""Minimal CoAP confirmable-message adapter and loopback test simulator.

Implements RFC 7252 message framing for CON requests with Uri-Path options.
DTLS is intentionally delegated to an externally configured secure socket;
plain UDP must remain loopback-only and is for test harness use.
"""
from __future__ import annotations
import socket
import struct
from dataclasses import dataclass
from legion_core import Decision, Policy

VERSION = 1
CON = 0
CODE_GET = 1
CODE_POST = 2
CODE_PUT = 3
CODE_DELETE = 4
METHODS = {"GET": CODE_GET, "POST": CODE_POST, "PUT": CODE_PUT, "DELETE": CODE_DELETE}


def _option(number: int, value: bytes, previous: int) -> bytes:
    delta = number - previous
    if delta < 0:
        raise ValueError("CoAP options must be ordered")
    if delta < 13:
        dn, de = delta, b""
    elif delta < 269:
        dn, de = 13, bytes([delta - 13])
    else:
        dn, de = 14, struct.pack("!H", delta - 269)
    length = len(value)
    if length < 13:
        ln, le = length, b""
    elif length < 269:
        ln, le = 13, bytes([length - 13])
    else:
        ln, le = 14, struct.pack("!H", length - 269)
    return bytes([(dn << 4) | ln]) + de + le + value


def encode_request(method: str, path: str, message_id: int = 1, token: bytes = b"\x01") -> bytes:
    if method not in METHODS or not 0 <= message_id <= 65535 or len(token) > 8:
        raise ValueError("invalid CoAP method, message id or token")
    segments = [s.encode() for s in path.strip("/").split("/") if s]
    header = bytes([(VERSION << 6) | (CON << 4) | len(token), METHODS[method]]) + struct.pack("!H", message_id) + token
    options, previous = b"", 0
    for segment in segments:
        options += _option( UriPathNumber, segment, previous)
        previous = UriPathNumber
    return header + options


UriPathNumber = 11


@dataclass
class CoAPAdapter:
    policy: Policy
    device_id: str

    def request(self, host: str, port: int, method: str, path: str, timeout: float = 1.0) -> bytes:
        if self.policy.authorize_resource(self.device_id, "/" + path.strip("/"), method) != Decision.ALLOW:
            raise PermissionError("Legion denied CoAP resource")
        packet = encode_request(method, path)
        # Host is caller-provided and must already be an owner-approved local endpoint.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(timeout)
            sock.sendto(packet, (host, port))
            response, _ = sock.recvfrom(2048)
            return response


class SimulatedCoAPServer:
    """Loopback UDP simulator; accepts only policy-authorized device/path tuples."""
    def __init__(self, policy: Policy, device_id: str, host: str = "127.0.0.1", port: int = 0):
        self.policy, self.device_id = policy, device_id
        self.socket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.socket.bind((host, port))
        self.address = self.socket.getsockname()

    def serve_once(self, response_payload: bytes = b"ok"):
        packet, peer = self.socket.recvfrom(2048)
        if len(packet) < 4 or packet[0] >> 6 != VERSION:
            self.socket.sendto(b"\x70\x80\x00\x00", peer)
            return
        tkl = packet[0] & 0x0F
        if tkl > 8 or len(packet) < 4 + tkl:
            self.socket.sendto(b"\x70\x80\x00\x00", peer)
            return
        code, mid = packet[1], packet[2:4]
        token = packet[4:4+tkl]
        pos, option_no, segments = 4+tkl, 0, []
        try:
            while pos < len(packet):
                if packet[pos] == 0xFF:
                    break
                first = packet[pos]; pos += 1
                delta, length = first >> 4, first & 0x0F
                if delta == 15 or length == 15: raise ValueError("reserved option nibble")
                if delta == 13: delta = packet[pos] + 13; pos += 1
                elif delta == 14: delta = struct.unpack("!H", packet[pos:pos+2])[0] + 269; pos += 2
                if length == 13: length = packet[pos] + 13; pos += 1
                elif length == 14: length = struct.unpack("!H", packet[pos:pos+2])[0] + 269; pos += 2
                option_no += delta
                value = packet[pos:pos+length]; pos += length
                if len(value) != length: raise ValueError("truncated option")
                if option_no == UriPathNumber: segments.append(value.decode())
        except (IndexError, ValueError, UnicodeDecodeError):
            self.socket.sendto(b"\x70\x80\x00\x00", peer)
            return
        method = {1:"GET",2:"POST",3:"PUT",4:"DELETE"}.get(code)
        path = "/" + "/".join(segments)
        if not method or self.policy.authorize_resource(self.device_id, path, method) != Decision.ALLOW:
            response_code, payload = 0x81, b"denied"
        else:
            response_code, payload = 0x45, response_payload
        response = bytes([(VERSION << 6) | (2 << 4) | tkl, response_code]) + mid + token + b"\xff" + payload
        self.socket.sendto(response, peer)

    def close(self):
        self.socket.close()
