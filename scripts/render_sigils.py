#!/usr/bin/env python3
"""Render and smoke-test every registry sigil in light/dark themes and five sizes."""
from __future__ import annotations

import json
from io import BytesIO
from pathlib import Path
import sys

import cairosvg
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SIGILS = ROOT / "docs" / "identity" / "sigils"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "artifacts" / "sigils"
SIZES = (24, 32, 64, 128, 256)
THEMES = {
    "light": {"foreground": "#171717", "background": (245, 245, 245, 255), "text": (20, 20, 20, 255)},
    "dark": {"foreground": "#f5f5f5", "background": (30, 30, 30, 255), "text": (245, 245, 245, 255)},
}


def main() -> None:
    manifest = json.loads((SIGILS / "registry.json").read_text(encoding="utf-8"))
    records = manifest["sigils"]
    if len(records) != 11:
        raise SystemExit(f"expected 11 sigils, found {len(records)}")
    OUT.mkdir(parents=True, exist_ok=True)
    contact = {theme: [] for theme in THEMES}
    checks = []
    for record in records:
        sid = record["id"]
        svg = (SIGILS / "assets" / f"{sid}.svg").read_text(encoding="utf-8")
        if record["geometry"]["path_d"] not in svg:
            raise SystemExit(f"{sid}: SVG/manifest geometry mismatch")
        for theme, spec in THEMES.items():
            source = svg.replace("<svg ", f'<svg color="{spec["foreground"]}" ', 1)
            for size in SIZES:
                png = cairosvg.svg2png(bytestring=source.encode("utf-8"), output_width=size, output_height=size)
                image = Image.open(BytesIO(png)).convert("RGBA")
                alpha = image.getchannel("A")
                bbox = alpha.getbbox()
                if bbox is None:
                    raise SystemExit(f"{sid}@{size}/{theme}: blank render")
                left, top, right, bottom = bbox
                if left < 1 or top < 1 or right > size - 1 or bottom > size - 1:
                    raise SystemExit(f"{sid}@{size}/{theme}: content touches or clips canvas: {bbox}")
                colors = image.getcolors(maxcolors=size * size) or []
                visible_colors = {color[:3] for count, color in colors if color[3] > 0}
                if spec["foreground"] == "#171717" and (23, 23, 23) not in visible_colors:
                    raise SystemExit(f"{sid}@{size}/{theme}: foreground token missing")
                if spec["foreground"] == "#f5f5f5" and (245, 245, 245) not in visible_colors:
                    raise SystemExit(f"{sid}@{size}/{theme}: foreground token missing")
                checks.append({
                    "id": sid, "size": size, "theme": theme, "bbox": list(bbox),
                    "nonblank": True,
                    "edge_clearance_px": min(left, top, size-right, size-bottom),
                    "foreground_token_applied": True,
                })
                image.save(OUT / f"{sid}-{size}-{theme}.png")
                if size == 256:
                    tile = Image.new("RGBA", (288, 316), spec["background"])
                    tile.alpha_composite(image, ((288-image.width)//2, 8))
                    ImageDraw.Draw(tile).text((12, 278), sid, fill=spec["text"])
                    contact[theme].append(tile)
    columns = 4
    rows = (len(records) + columns - 1) // columns
    for theme, cells in contact.items():
        sheet = Image.new("RGBA", (columns*288, rows*316), THEMES[theme]["background"])
        for i, tile in enumerate(cells):
            sheet.alpha_composite(tile, ((i % columns)*288, (i // columns)*316))
        sheet.convert("RGB").save(OUT / f"sigil-contact-sheet-{theme}.png")
    report = {
        "registry_id": manifest["registry_id"],
        "sizes": list(SIZES),
        "themes": list(THEMES),
        "rendered_count": len(checks),
        "sigil_count": len(records),
        "checks": checks,
    }
    (OUT / "render-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"PASS: rendered {len(records)} sigils at {len(SIZES)} sizes in {len(THEMES)} themes ({len(checks)} PNGs)")
    print("PASS: no blank renders, no canvas-edge clipping, foreground tokens applied")
    print(f"CONTACT_SHEET_LIGHT={OUT / 'sigil-contact-sheet-light.png'}")
    print(f"CONTACT_SHEET_DARK={OUT / 'sigil-contact-sheet-dark.png'}")


if __name__ == "__main__":
    main()
