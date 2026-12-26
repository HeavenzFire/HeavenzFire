"""Deterministic procedural OASIS image and frame-sequence generator."""
from __future__ import annotations
import hashlib, math, random, struct, time, zlib
from pathlib import Path

class MediaGenerationError(ValueError):
    pass

def _validate(prompt, seed, width, height):
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 2000:
        raise MediaGenerationError("prompt must contain 1..2000 non-whitespace characters")
    if type(seed) is not int or not -(2**63) <= seed < 2**63:
        raise MediaGenerationError("seed must be a signed 64-bit integer")
    if type(width) is not int or type(height) is not int or not 16 <= width <= 512 or not 16 <= height <= 512:
        raise MediaGenerationError("width and height must each be in 16..512")
    return hashlib.sha256(prompt.strip().encode("utf-8")).digest()

def render_rgb(prompt, seed=0, width=128, height=128, *, frame_index=0, frame_count=1):
    digest = _validate(prompt, seed, width, height)
    if type(frame_index) is not int or type(frame_count) is not int or frame_count < 1 or not 0 <= frame_index < frame_count:
        raise MediaGenerationError("frame_index/frame_count are out of bounds")
    rng = random.Random(seed ^ int.from_bytes(digest[:8], "big"))
    palette = [tuple(48 + digest[i * 3 + j] % 176 for j in range(3)) for i in range(3)]
    blobs = [(rng.random(), rng.random(), 0.06 + rng.random() * 0.2, rng.uniform(-math.pi, math.pi)) for _ in range(7)]
    phase = frame_index / max(1, frame_count) * math.tau
    sx, sy = 1.5 + digest[9] / 128, 1.5 + digest[10] / 128
    out, cursor = bytearray(width * height * 3), 0
    for y in range(height):
        ny = y / max(1, height - 1)
        for x in range(width):
            nx = x / max(1, width - 1)
            field = math.sin((nx * sx + phase * .12) * math.tau) * math.cos((ny * sy - phase * .10) * math.tau)
            field += .35 * math.sin((nx + ny) * math.tau * (1 + digest[11] % 4) + phase * .3)
            for bx, by, radius, angle in blobs:
                dx = nx - bx - .025 * math.sin(phase + angle)
                dy = ny - by - .025 * math.cos(phase + angle)
                field += .24 * math.exp(-(dx * dx + dy * dy) / (radius * radius))
            t = max(0., min(1., .5 + field * .22))
            band = (math.sin((nx * .7 + ny * .9) * math.tau + phase) + 1) * .5
            c0, c1, c2 = palette
            for ch in range(3):
                a = c0[ch] * (1 - t) + c1[ch] * t
                out[cursor] = max(0, min(255, int(a * (1 - band * .22) + c2[ch] * band * .22)))
                cursor += 1
    return bytes(out)

def _png_chunk(kind, data):
    payload = kind + data
    return struct.pack(">I", len(data)) + payload + struct.pack(">I", zlib.crc32(payload) & 0xffffffff)

def encode_png(rgb, width, height):
    if len(rgb) != width * height * 3:
        raise MediaGenerationError("RGB buffer length does not match dimensions")
    rows = b"".join(b"\x00" + rgb[y * width * 3:(y + 1) * width * 3] for y in range(height))
    return (b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0))
            + _png_chunk(b"IDAT", zlib.compress(rows, 9)) + _png_chunk(b"IEND", b""))

def _gif_lzw(indices):
    # Frequent clear codes keep the dictionary below 512 entries; 9-bit codes suffice.
    codes = []
    for start in range(0, len(indices), 180):
        codes.append(256)
        codes.extend(indices[start:start + 180])
    codes.append(257)
    packed, acc, bits = bytearray(), 0, 0
    for code in codes:
        acc |= code << bits
        bits += 9
        while bits >= 8:
            packed.append(acc & 255)
            acc >>= 8
            bits -= 8
    if bits:
        packed.append(acc & 255)
    return bytes(packed)

def encode_gif(frames, width, height, fps):
    if not frames or any(len(frame) != width * height * 3 for frame in frames):
        raise MediaGenerationError("GIF requires non-empty, dimension-matched RGB frames")
    if type(fps) is not int or not 1 <= fps <= 30:
        raise MediaGenerationError("fps must be an integer in 1..30")
    out = bytearray(b"GIF89a" + struct.pack("<HH", width, height) + bytes([0xF7, 0, 0]))
    for i in range(256):
        out.extend((((i >> 5) & 7) * 255 // 7, ((i >> 2) & 7) * 255 // 7, (i & 3) * 255 // 3))
    out.extend(b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00")
    delay = max(1, round(100 / fps))
    for frame in frames:
        idx = bytes(((frame[i] >> 5) << 5) | ((frame[i + 1] >> 5) << 2) | (frame[i + 2] >> 6) for i in range(0, len(frame), 3))
        out.extend(b"\x21\xf9\x04\x00" + struct.pack("<H", delay) + b"\x00\x00")
        out.extend(b"\x2c" + struct.pack("<HHHHB", 0, 0, width, height, 0))
        compressed = _gif_lzw(idx)
        out.append(8)
        for offset in range(0, len(compressed), 255):
            block = compressed[offset:offset + 255]
            out.append(len(block))
            out.extend(block)
        out.append(0)
    out.append(0x3b)
    return bytes(out)

class NativeMediaEngine:
    VERSION = "0.1.0-procedural"
    def generate_image(self, prompt, output, *, seed=0, width=128, height=128):
        started = time.perf_counter()
        data = encode_png(render_rgb(prompt, seed, width, height), width, height)
        path = Path(output)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return {"path": str(path), "width": width, "height": height, "bytes": len(data),
                "seconds": time.perf_counter() - started, "sha256": hashlib.sha256(data).hexdigest(),
                "model": self.VERSION, "conditioning": "prompt-sha256+seed"}
    def generate_video(self, prompt, output_dir, *, seed=0, width=128, height=128, fps=6, duration=2., frames=None):
        _validate(prompt, seed, width, height)
        if type(fps) is not int or not 1 <= fps <= 30:
            raise MediaGenerationError("fps must be an integer in 1..30")
        if not isinstance(duration, (int, float)) or not math.isfinite(duration) or not .1 <= duration <= 10:
            raise MediaGenerationError("duration must be finite and in 0.1..10 seconds")
        count = round(fps * duration) if frames is None else frames
        if type(count) is not int or not 2 <= count <= 120:
            raise MediaGenerationError("frames must be an integer in 2..120")
        started, root = time.perf_counter(), Path(output_dir)
        root.mkdir(parents=True, exist_ok=True)
        rgbs, paths, timings = [], [], []
        for index in range(count):
            t0 = time.perf_counter()
            rgb = render_rgb(prompt, seed, width, height, frame_index=index, frame_count=count)
            path = root / f"frame-{index:03d}.png"
            path.write_bytes(encode_png(rgb, width, height))
            rgbs.append(rgb); paths.append(str(path)); timings.append(time.perf_counter() - t0)
        gif = encode_gif(rgbs, width, height, fps)
        gif_path = root / "animation.gif"
        gif_path.write_bytes(gif)
        return {"gif": str(gif_path), "frames": paths, "frame_count": count, "width": width, "height": height,
                "fps": fps, "duration_seconds": count / fps, "gif_bytes": len(gif),
                "frame_png_bytes": sum(Path(p).stat().st_size for p in paths),
                "seconds": time.perf_counter() - started, "seconds_per_frame": sum(timings) / count,
                "model": self.VERSION, "temporal_method": "shared procedural latent with bounded sinusoidal drift"}
