#!/usr/bin/env python3
"""Validate W3-2 registry, source-copy identity, and SVG security/geometry."""
import hashlib, json, re
import xml.etree.ElementTree as ET
from pathlib import Path

REGISTRY_PATH = Path(__file__).resolve().with_name("registry.json")
SVG_NS = "{http://www.w3.org/2000/svg}"
ID_RE = re.compile(r"^[a-z0-9]+(?:[.-][a-z0-9]+)*$")

def git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()

def fail(message: str) -> None:
    raise SystemExit("FAIL: " + message)

data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
if data.get("registryId") != "HF-SIGIL-REGISTRY-W3-2" or data.get("schemaVersion") != "1.0.0":
    fail("registry identity/schema mismatch")
if data.get("mergePolicy", {}).get("mergeAuthorized") is not False:
    fail("main merge must remain disabled")
collections = data.get("collections")
if not isinstance(collections, list):
    fail("collections must be an array")
ids, alias_keys, hashes = set(), set(), {}
records = [r for c in collections for r in c.get("records", [])]
for record in records:
    sid = record.get("id", "")
    if not ID_RE.fullmatch(sid) or sid in ids:
        fail("invalid or duplicate record id: " + sid)
    ids.add(sid)
for record in records:
    sid = record["id"]
    if record.get("collection") != "queens-pantheon":
        fail("unexpected collection assignment: " + sid)
    if not record.get("sourceProvenance", {}).get("classification"):
        fail("missing source provenance: " + sid)
    if record.get("zachCanon", {}).get("status") == "approved" and not record["zachCanon"].get("approvalRef"):
        fail("canon approval has no evidence: " + sid)
    for alias in record.get("aliases", []):
        key = alias.normalize("NFC").casefold()
        if key in alias_keys or key in ids:
            fail("alias collision: " + alias)
        alias_keys.add(key)
    art = record.get("artwork", {})
    if art.get("svg") != f"assets/{sid}.svg":
        fail("unexpected asset path: " + sid)
    raw = (REGISTRY_PATH.parent / art["svg"]).read_bytes()
    expected_blob = record["sourceProvenance"].get("sourceAssetGitBlobSha")
    if git_blob_sha(raw) != expected_blob:
        fail("source/copy Git blob mismatch: " + sid)
    root = ET.fromstring(raw)
    if root.tag != SVG_NS + "svg" or root.attrib.get("viewBox") != "0 0 100 100":
        fail("SVG root/viewBox mismatch: " + sid)
    if len(root) != 1 or root[0].tag != SVG_NS + "path":
        fail("expected one path: " + sid)
    path = root[0]
    geom = art.get("geometry", {})
    if path.attrib.get("d") != geom.get("path_d"):
        fail("manifest/SVG path mismatch: " + sid)
    if path.attrib.get("fill") != "none" or path.attrib.get("stroke") != "currentColor":
        fail("fill/stroke mismatch: " + sid)
    if path.attrib.get("stroke-width") != "4" or path.attrib.get("stroke-linecap") != "round" or path.attrib.get("stroke-linejoin") != "round":
        fail("stroke contract mismatch: " + sid)
    if re.search(rb"<script|href=|<image|foreignObject|on[a-z]+\s*=", raw, re.I):
        fail("active/external SVG content: " + sid)
    hashes[sid] = hashlib.sha256(raw).hexdigest()

jeu = next((c for c in collections if c.get("collectionId") == "jeu"), None)
queens = next((c for c in collections if c.get("collectionId") == "queens-pantheon"), None)
if jeu is None or jeu.get("records") != []:
    fail("Jeu must remain an explicit empty collection until source exists")
if queens is None or len(queens.get("records", [])) != 11:
    fail("expected 11 recovered queens/pantheon source records")
print(json.dumps({"status":"PASS","records":len(records),"unique_ids":len(ids),
    "unique_aliases":len(alias_keys),"source_byte_identity":"PASS",
    "svg_xml_geometry_security":"PASS","jeu_records":0,"sha256":hashes},indent=2,sort_keys=True))
