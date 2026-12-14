#!/usr/bin/env python3
"""Render and smoke-test every registry sigil at five production sizes."""
from __future__ import annotations

import json
from pathlib import Path
import sys

import cairosvg
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SIGILS = ROOT / "docs" / "identity" / "sigils"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "artifacts" / "sigils"
SIZES = (24, 32, 64, 128, 256)
BG = (245, 245, 245, 255)
FG = "#171717"


def main() -> None:
    manifest = json.loads((SIGILS / "registry.json").read_text(encoding="utf-8"))
    records = manifest["sigils"]
    if len(records) != 11:
        raise SystemExit(f"expected 11 sigils, found {len(records)}")
    OUT.mkdir(parents=True, exist_ok=True)
    cells = []
    checks = []
    for record in records:
        sid = record["id"]
        svg = (SIGILS / "assets" / f"{sid}.svg").read_text(encoding="utf-8")
        if record["geometry"]["path_d"] not in svg:
            raise SystemExit(f"{sid}: SVG/manifest geometry mismatch")
        # Resolve currentColor only at render time; master assets remain tokenized.
        source = svg.replace("<svg ", f'<svg color="{FG}" ', 1)
        for size in SIZES:
            png = cairosvg.svg2png(bytestring=source.encode("utf-8"), output_width=size, output_height=size)
            from io import BytesIO
            image = Image.open(BytesIO(png)).convert("RGBA")
            alpha = image.getchannel("A")
            bbox = alpha.getbbox()
            if bbox is None:
                raise SystemExit(f"{sid}@{size}: blank render")
            left, top, right, bottom = bbox
            if left < 1 or top < 1 or right > size - 1 or bottom > size - 1:
                raise SystemExit(f"{sid}@{size}: content touches or clips canvas: {bbox}")
            if alpha.getbbox() == (0, 0, size, size):
                raise SystemExit(f"{sid}@{size}: invalid full-canvas alpha")
            checks.append({"id": sid, "size": size, "bbox": list(bbox), "nonblank": True, "edge_clearance_px": min(left, top, size-right, size-bottom)})
            if size == 256:
                tile = Image.new("RGBA", (288, 316), BG)
                image.thumbnail((256, 256))
                tile.alpha_composite(image, ((288-image.width)//2, 8))
                draw = ImageDraw.Draw(tile)
                draw.text((12, 278), sid, fill=(20,20,20,255))
                cells.append(tile)
            image.save(OUT / f"{sid}-{size}.png")
    columns = 4
    rows = (len(cells) + columns - 1) // columns
    sheet = Image.new("RGBA", (columns*288, rows*316), (225,225,225,255))
    for i, tile in enumerate(cells):
        sheet.alpha_composite(tile, ((i % columns)*288, (i // columns)*316))
    sheet.convert("RGB").save(OUT / "sigil-contact-sheet.png")
    (OUT / "render-report.json").write_text(json.dumps({
        "registry_id": manifest["registry_id"],
        "sizes": list(SIZES),
        "rendered_count": len(checks),
        "sigil_count": len(records),
        "checks": checks,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"PASS: rendered {len(records)} sigils at {len(SIZES)} sizes ({len(checks)} PNGs); no blank or edge-clipped renders")
    print(f"CONTACT_SHEET={OUT / 'sigil-contact-sheet.png'}")


if __name__ == "__main__":
    main()
