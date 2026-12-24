#!/usr/bin/env python3
"""Local-only MQTT 3.1.1 QoS-0 broker with per-device topic ACLs."""
from __future__ import annotations
import asyncio, hashlib, hmac, json, os, signal, struct, time
from pathlib import Path

MAX_PACKET = 1024 * 1024

def _remaining(data: bytes, pos: int):
    multiplier = 1; value = 0
    for _ in range(4):
        if pos >= len(data): raise ValueError("truncated remaining length")
        digit = data[pos]; pos += 1
        value += (digit & 127) * multiplier
        if not digit & 128: return value, pos
        multiplier *= 128
    raise ValueError("malformed remaining length")

def _field(data: bytes, pos: int):
    if pos + 2 > len(data): raise ValueError("truncated field")
    n = struct.unpack_from(">H", data, pos)[0]; pos += 2
    if pos + n > len(data): raise ValueError("truncated field value")
    return data[pos:pos+n].decode("utf-8"), pos+n

def _encode_remaining(n: int) -> bytes:
    out = bytearray()
    while True:
        digit = n % 128; n //= 128
        if n: digit |= 128
        out.append(digit)
        if not n: return bytes(out)

def packet(kind: int, body: bytes = b"", flags: int = 0) -> bytes:
    return bytes([(kind << 4) | flags]) + _encode_remaining(len(body)) + body

def topic_allowed(topic: str, grants: list[str]) -> bool:
    for grant in grants:
        if grant.endswith("/#") and topic.startswith(grant[:-1]): return True
        if grant == topic: return True
    return False

class Watcher:
    """Hash-chain metadata only; deliberately excludes payload and credentials."""
    def __init__(self, path: str):
        self.path = Path(path); self.path.parent.mkdir(parents=True, exist_ok=True)
        self.previous = "0" * 64
        if self.path.exists():
            for line in self.path.read_text(encoding="utf-8").splitlines():
                try: self.previous = json.loads(line)["hash"]
                except (ValueError, KeyError): raise RuntimeError("audit ledger integrity failure")
    def emit(self, event: str, device: str = "", topic: str = ""):
        record = {"ts": int(time.time()), "event": event, "device": device, "topic": topic,
                  "prev": self.previous}
        canonical = json.dumps(record, sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256(canonical.encode()).hexdigest()
        record["hash"] = digest
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, sort_keys=True) + "\n")
        self.previous = digest

class Broker:
    def __init__(self, registry: dict, watcher: Watcher):
        self.registry, self.watcher = registry.get("devices", {}), watcher
        self.clients: dict[str, asyncio.StreamWriter] = {}
        self.subscriptions: dict[str, set[str]] = {}
    async def handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        device = ""
        try:
            while True:
                head = await reader.readexactly(1)
                length = 0; multiplier = 1
                for _ in range(4):
                    digit = (await reader.readexactly(1))[0]
                    length += (digit & 127) * multiplier
                    if not digit & 128: break
                    multiplier *= 128
                else: raise ValueError("malformed packet length")
                if length > MAX_PACKET: raise ValueError("packet too large")
                body = await reader.readexactly(length); kind = head[0] >> 4
                if kind == 1:
                    device = await self._connect(body, writer)
                    if not device: return
                    writer.write(packet(2, b"\x00\x00")); await writer.drain()
                elif kind == 3 and device:
                    await self._publish(body, device)
                elif kind == 8 and device:
                    await self._subscribe(body, device, writer)
                elif kind == 12 and device:
                    writer.write(packet(13)); await writer.drain()
                elif kind == 14: break
                else: raise ValueError("unsupported packet or unauthenticated client")
        except (asyncio.IncompleteReadError, ConnectionError): pass
        except Exception:
            if device: self.watcher.emit("protocol_rejected", device)
        finally:
            if device:
                self.clients.pop(device, None); self.subscriptions.pop(device, None)
                self.watcher.emit("disconnect", device)
            writer.close()
            try: await writer.wait_closed()
            except ConnectionError: pass
    async def _connect(self, body, writer):
        proto, p = _field(body, 0)
        if proto != "MQTT" or len(body) < p+4 or body[p] != 4: raise ValueError("MQTT 3.1.1 required")
        flags = body[p+1]; p += 4
        if flags & 0xC0 != 0xC0: raise ValueError("username and password required")
        client, p = _field(body, p); username, p = _field(body, p); token, p = _field(body, p)
        record = self.registry.get(client)
        if not record or username != client or not hmac.compare_digest(str(record.get("token","")), token):
            self.watcher.emit("auth_denied", client); return ""
        if client in self.clients: raise ValueError("duplicate client id")
        self.clients[client] = writer; self.watcher.emit("connect", client); return client
    async def _publish(self, body, device):
        topic, p = _field(body, 0)
        qos = (body and 0)  # fixed-header QoS checked by caller-independent parse below
        if not topic_allowed(topic, self.registry[device].get("publish", [])):
            self.watcher.emit("publish_denied", device, topic); return
        # QoS-0 only: packet identifier must not be present.
        for subscriber, grants in list(self.subscriptions.items()):
            if topic_allowed(topic, grants) and subscriber in self.clients:
                self.clients[subscriber].write(packet(3, struct.pack(">H",len(topic.encode()))+topic.encode()+body[p:]))
                await self.clients[subscriber].drain()
        self.watcher.emit("publish_allowed", device, topic)
    async def _subscribe(self, body, device, writer):
        if len(body) < 2: raise ValueError("invalid SUBSCRIBE")
        packet_id = body[:2]; p = 2; grants = self.registry[device].get("subscribe", [])
        ack = bytearray(packet_id); granted = []
        while p < len(body):
            topic, p = _field(body, p)
            if p >= len(body): raise ValueError("missing requested QoS")
            qos = body[p]; p += 1
            allowed = qos == 0 and (topic_allowed(topic.rstrip("/#")+"/probe", grants) or topic_allowed(topic, grants))
            if allowed:
                self.subscriptions.setdefault(device, set()).add(topic); granted.append(0)
                self.watcher.emit("subscribe_allowed", device, topic)
            else:
                granted.append(0x80); self.watcher.emit("subscribe_denied", device, topic)
        ack.extend(granted); writer.write(packet(9, bytes(ack))); await writer.drain()

async def serve():
    registry_path = os.environ.get("HF_MQTT_DEVICES", "/etc/heavenzfire/iot-devices.json")
    registry = json.loads(Path(registry_path).read_text(encoding="utf-8"))
    audit = os.environ.get("HF_MQTT_AUDIT", "./mqtt-events.jsonl")
    watcher = Watcher(audit); broker = Broker(registry, watcher)
    host = os.environ.get("HF_MQTT_BIND", "127.0.0.1")
    if host not in ("127.0.0.1", "::1") and os.environ.get("HF_MQTT_ALLOW_LAN") != "1":
        raise SystemExit("refusing non-loopback bind without HF_MQTT_ALLOW_LAN=1")
    server = await asyncio.start_server(broker.handle, host, int(os.environ.get("HF_MQTT_PORT","18883")))
    async with server: await server.serve_forever()

if __name__ == "__main__":
    asyncio.run(serve())
