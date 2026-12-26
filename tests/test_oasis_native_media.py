import http.client, json, socket, tempfile, threading, time, unittest, zlib
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch
from src.oasis.native_media import MediaGenerationError, NativeMediaEngine, render_rgb
from src.oasis.native_media_server import LocalMediaServer
from src.oasis.bridge import OASISBridge
from src.oasis.generation import GenerationManager, JobState
from src.oasis.native_media_provider import NativeImageProvider
from src.oasis.native_media_cli import main

def _decode_gif_frames(data):
    if data[:6] != b"GIF89a": raise AssertionError("bad GIF header")
    width, height = int.from_bytes(data[6:8], "little"), int.from_bytes(data[8:10], "little")
    packed = data[10]; pos = 13
    if packed & 0x80: pos += 3 * (2 ** ((packed & 7) + 1))
    decoded = []
    while pos < len(data):
        marker = data[pos]; pos += 1
        if marker == 0x3B: break
        if marker == 0x21:
            pos += 1
            while True:
                size = data[pos]; pos += 1
                if size == 0: break
                pos += size
            continue
        if marker != 0x2C: raise AssertionError("invalid GIF block marker")
        left, top, fw, fh, flags = __import__("struct").unpack("<HHHHB", data[pos:pos+9]); pos += 9
        self_size = data[pos]; pos += 1
        chunks = bytearray()
        while True:
            size = data[pos]; pos += 1
            if size == 0: break
            chunks.extend(data[pos:pos+size]); pos += size
        clear, end = 1 << self_size, (1 << self_size) + 1
        code_size, next_code = self_size + 1, (1 << self_size) + 2
        table = [bytes([i]) for i in range(clear)] + [None, None]
        bitpos, previous, pixels = 0, None, bytearray()
        while bitpos + code_size <= len(chunks) * 8:
            bytepos, shift = divmod(bitpos, 8)
            word = int.from_bytes(chunks[bytepos:bytepos+3], "little")
            code = (word >> shift) & ((1 << code_size) - 1)
            bitpos += code_size
            if code == clear:
                table = [bytes([i]) for i in range(clear)] + [None, None]
                code_size, next_code, previous = self_size + 1, (1 << self_size) + 2, None
                continue
            if code == end: break
            if code < len(table) and table[code] is not None: entry = table[code]
            elif code == next_code and previous is not None: entry = previous + previous[:1]
            else: raise AssertionError("invalid GIF LZW code")
            pixels.extend(entry)
            if previous is not None and next_code < 4096:
                if len(table) == next_code: table.append(previous + entry[:1])
                else: table[next_code] = previous + entry[:1]
                next_code += 1
                if next_code == (1 << code_size) and code_size < 12: code_size += 1
            previous = entry
        if fw != width or fh != height or len(pixels) != width * height:
            raise AssertionError("GIF frame dimensions or decoded pixel count invalid")
        decoded.append(bytes(pixels))
    return decoded


class NativeMediaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.engine = NativeMediaEngine()
    def tearDown(self):
        self.tmp.cleanup()
    def test_prompt_seed_determinism_and_prompt_conditioning(self):
        a = render_rgb("violet floating geometry", 41, 64, 48)
        self.assertEqual(a, render_rgb("violet floating geometry", 41, 64, 48))
        self.assertNotEqual(a, render_rgb("violet floating geometry", 42, 64, 48))
        self.assertNotEqual(a, render_rgb("amber floating geometry", 41, 64, 48))
    def test_png_signature_dimensions_and_deterministic_file(self):
        a = self.engine.generate_image("quiet oceanic geometry", self.root / "a.png", seed=7, width=80, height=60)
        b = self.engine.generate_image("quiet oceanic geometry", self.root / "b.png", seed=7, width=80, height=60)
        data = (self.root / "a.png").read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(data, (self.root / "b.png").read_bytes())
        self.assertEqual(a["sha256"], b["sha256"])
        self.assertEqual(int.from_bytes(data[16:20], "big"), 80)
        self.assertEqual(int.from_bytes(data[20:24], "big"), 60)
        at = data.index(b"IDAT"); size = int.from_bytes(data[at-4:at], "big")
        self.assertEqual(len(zlib.decompress(data[at+4:at+4+size])), 60 * (1 + 80 * 3))
    def test_video_output_magic_dimensions_and_frame_count(self):
        result = self.engine.generate_video("slow drifting nebula", self.root / "clip", seed=12,
            width=48, height=40, fps=5, duration=1.2)
        self.assertEqual(result["frame_count"], 6)
        for name in result["frames"]:
            frame = Path(name).read_bytes()
            self.assertEqual(frame[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(int.from_bytes(frame[16:20], "big"), 48)
            self.assertEqual(int.from_bytes(frame[20:24], "big"), 40)
        gif = Path(result["gif"]).read_bytes()
        self.assertEqual(gif[:6], b"GIF89a")
        self.assertEqual(int.from_bytes(gif[6:8], "little"), 48)
        self.assertEqual(int.from_bytes(gif[8:10], "little"), 40)
        self.assertEqual(gif.count(b"\x21\xf9\x04"), 6)
        self.assertEqual(len(_decode_gif_frames(gif)), 6)
        self.assertTrue(gif.endswith(b"\x3b"))
    def test_video_determinism(self):
        a = self.engine.generate_video("moving abstract garden", self.root / "one", seed=3, width=32, height=32, frames=4, fps=4)
        b = self.engine.generate_video("moving abstract garden", self.root / "two", seed=3, width=32, height=32, frames=4, fps=4)
        self.assertEqual(Path(a["gif"]).read_bytes(), Path(b["gif"]).read_bytes())
        for x, y in zip(a["frames"], b["frames"]):
            self.assertEqual(Path(x).read_bytes(), Path(y).read_bytes())
    def test_parameter_bounds(self):
        for args in [("", 0, 32, 32), ("x", 2**63, 32, 32), ("x", 0, 15, 32), ("x", 0, 32, 513)]:
            with self.assertRaises(MediaGenerationError): render_rgb(*args)
        for kwargs in [{"fps":31}, {"duration":11}, {"frames":1}]:
            with self.assertRaises(MediaGenerationError): self.engine.generate_video("x", self.root / "bad", **kwargs)
    def test_no_network_egress_during_generation(self):
        def denied(*args, **kwargs): raise AssertionError("generation attempted a network connection")
        with patch.object(socket.socket, "connect", denied), patch.object(socket, "create_connection", denied):
            self.engine.generate_image("offline proof", self.root / "offline.png", width=32, height=32)
            self.engine.generate_video("offline proof", self.root / "offline-video", frames=2, width=32, height=32)
    def test_server_rejects_non_loopback_bind(self):
        with self.assertRaises(ValueError): LocalMediaServer(self.root / "bad", host="0.0.0.0", port=0)
    def test_http_requires_explicit_consent(self):
        server = LocalMediaServer(self.root / "http", port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
            conn.request("POST", "/generate/image", body=json.dumps({"prompt":"local", "width":32,"height":32}),
                         headers={"Content-Type":"application/json"})
            response = conn.getresponse(); payload = json.loads(response.read())
            self.assertEqual(response.status, 403); self.assertEqual(payload["error"], "explicit_consent_required")
            conn.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=3)
    def test_http_generates_after_consent(self):
        server = LocalMediaServer(self.root / "http-ok", port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
            conn.request("POST", "/generate/image", body=json.dumps({"prompt":"consented", "seed":5,"width":32,"height":32}),
                         headers={"Content-Type":"application/json", "X-HeavenzFire-Consent":"yes"})
            response = conn.getresponse(); payload = json.loads(response.read())
            self.assertEqual(response.status, 200); self.assertTrue(payload["ok"])
            self.assertFalse(Path(payload["result"]["path"]).is_absolute())
            self.assertEqual((self.root / "http-ok" / "generated.png").read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
            conn.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=3)
    def test_http_loopback_origin_and_preflight(self):
        server = LocalMediaServer(self.root / "cors", port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            origin = f"http://127.0.0.1:{server.server_port}"
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
            conn.request("OPTIONS", "/generate/image", headers={"Origin":origin, "Access-Control-Request-Method":"POST", "Access-Control-Request-Headers":"content-type,x-heavenzfire-consent"})
            response = conn.getresponse(); response.read()
            self.assertEqual(response.status, 204)
            self.assertEqual(response.getheader("Access-Control-Allow-Origin"), origin)
            conn.close()
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
            conn.request("GET", "/health", headers={"Origin":"https://not-local.example"})
            response = conn.getresponse(); payload = json.loads(response.read())
            self.assertEqual(response.status, 403); self.assertEqual(payload["error"], "origin_or_host_not_allowed")
            conn.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=3)

    def test_http_video_endpoint_generates_gif(self):
        server = LocalMediaServer(self.root / "http-video", port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
            body = json.dumps({"prompt":"short loop", "seed":6, "width":32, "height":32, "fps":2, "frames":2})
            conn.request("POST", "/generate/video", body=body, headers={"Content-Type":"application/json", "X-HeavenzFire-Consent":"yes"})
            response = conn.getresponse(); payload = json.loads(response.read())
            self.assertEqual(response.status, 200); self.assertEqual(payload["result"]["frame_count"], 2)
            self.assertFalse(Path(payload["result"]["gif"]).is_absolute())
            self.assertEqual((self.root / "http-video" / "video" / "animation.gif").read_bytes()[:6], b"GIF89a")
            conn.close()
        finally:
            server.shutdown(); server.server_close(); thread.join(timeout=3)

    def test_native_provider_reuses_oasis_durable_job_and_library(self):
        library = self.root / "oasis-library"; library.mkdir()
        bridge = OASISBridge([library], self.root / "oasis-bridge-state")
        manager = GenerationManager(bridge, library, self.root / "oasis-job-state")
        job = manager.submit("native OASIS provider integration", {"seed":7,"width":32,"height":32}, "native-image-job-1")
        result = manager.run(job.job_id, NativeImageProvider())
        self.assertEqual(result.state, JobState.SUCCEEDED)
        data = Path(result.output_path).read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(bridge.get(result.image_id).sha256, result.output_sha256)
        self.assertEqual(result.provenance["provider_network_policy"], "none")
        self.assertEqual(result.provenance["provider_data_retention"], "none")

    def test_cli_image_and_video_commands(self):
        with redirect_stdout(StringIO()):
            self.assertEqual(main(["image", "--prompt", "cli image", "--width", "32", "--height", "32", "--output", str(self.root / "cli.png")]), 0)
            self.assertEqual(main(["video", "--prompt", "cli clip", "--width", "32", "--height", "32", "--frames", "2", "--fps", "2", "--output-dir", str(self.root / "cli-video")]), 0)
        self.assertEqual((self.root / "cli.png").read_bytes()[:8], b"\\x89PNG\\r\\n\\x1a\\n")
        self.assertEqual((self.root / "cli-video" / "animation.gif").read_bytes()[:6], b"GIF89a")

    def test_ci_runner_timing_and_output_size(self):
        start = time.perf_counter()
        image = self.engine.generate_image("benchmark procedural composition", self.root / "bench.png", seed=1, width=96, height=96)
        image_seconds = time.perf_counter() - start
        clip = self.engine.generate_video("benchmark procedural composition", self.root / "clip-bench", seed=1,
                                          width=96, height=96, fps=4, frames=4)
        print("NATIVE_MEDIA_BENCHMARK", {"resolution":"96x96", "image_seconds":round(image_seconds,6),
              "image_bytes":image["bytes"], "video_frame_seconds":round(clip["seconds_per_frame"],6),
              "gif_bytes":clip["gif_bytes"], "frame_png_bytes":clip["frame_png_bytes"]})
        self.assertGreater(image["bytes"], 100); self.assertGreater(clip["gif_bytes"], 100)

if __name__ == "__main__": unittest.main()
