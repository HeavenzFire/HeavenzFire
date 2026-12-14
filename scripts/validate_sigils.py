#!/usr/bin/env python3
"""Deterministic structural validation for HF-SIGIL-REGISTRY-W3-1."""
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SIGIL_ROOT = REPO_ROOT / "docs" / "identity" / "sigils"
MANIFEST = SIGIL_ROOT / "registry.json"
EXPECTED = {"sophia","lilith","odin","thor","loki","zazel","zadkiel","raziel","azrael","belial","yeshua"}

def fail(message):
    raise SystemExit("FAIL: " + message)

data = json.loads(MANIFEST.read_text(encoding="utf-8"))
if data.get("registry_id") != "HF-SIGIL-REGISTRY-W3-1":
    fail("registry_id mismatch")
if data.get("schema_version") != "1.0.0":
    fail("schema_version mismatch")
items = data.get("sigils")
if not isinstance(items, list) or len(items) != len(EXPECTED):
    fail("expected exactly 11 sigils")
ids = [item.get("id") for item in items]
if set(ids) != EXPECTED or len(ids) != len(set(ids)):
    fail("canonical IDs missing, unexpected, or duplicated")
for item in items:
    sid = item["id"]
    asset = SIGIL_ROOT / "assets" / (sid + ".svg")
    if not asset.is_file():
        fail(f"missing SVG: {sid}")
    root = ET.fromstring(asset.read_text(encoding="utf-8"))
    if root.tag != "{http://www.w3.org/2000/svg}svg":
        fail(f"{sid}: root is not SVG")
    if root.attrib.get("viewBox") != "0 0 100 100":
        fail(f"{sid}: viewBox mismatch")
    if len(root) != 1 or root[0].tag != "{http://www.w3.org/2000/svg}path":
        fail(f"{sid}: expected exactly one path")
    path = root[0]
    geom = item.get("geometry", {})
    if path.attrib.get("d") != geom.get("path_d"):
        fail(f"{sid}: manifest path differs from SVG path")
    if path.attrib.get("fill") != "none":
        fail(f"{sid}: fill must be none")
    if path.attrib.get("stroke") != "currentColor":
        fail(f"{sid}: stroke must be currentColor")
    if path.attrib.get("stroke-width") != "4":
        fail(f"{sid}: primary stroke width mismatch")
    if path.attrib.get("stroke-linecap") != "round" or path.attrib.get("stroke-linejoin") != "round":
        fail(f"{sid}: cap/join mismatch")
    raw = asset.read_text(encoding="utf-8")
    if re.search(r"<script|href=|xlink:href=|<image|foreignObject", raw, re.I):
        fail(f"{sid}: active or external content is prohibited")
    if item.get("provenance", {}).get("status") != "hf-original":
        fail(f"{sid}: provenance status missing")
print(f"PASS: {len(items)} sigils; manifest/SVG parity and structural policy checks passed")
