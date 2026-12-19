"""Manifest specifications only. This module does not create likeness assets, voices, or rigs."""
from __future__ import annotations
import hashlib, json
from pathlib import Path
from .ternary import Gate

COMPONENTS = (
    "identity_persona", "reference_stills", "sculpt_model", "skin_materials",
    "hair", "beard", "clothing", "eyes_gleam_rig", "ears", "hands",
    "gestures", "full_body_rig", "facial_lipsync", "voice_direction_consent",
    "local_inference_persona", "provenance_manifest", "version_hash",
)

def _component(value: str, **extra) -> dict:
    return {"specification": value, "gate": int(Gate.SPECIFIED), "evidence": None, **extra}

def build_manifest(channel: str) -> dict:
    if channel == "steve":
        persona = {
            "era": "Stanford-era presentation years",
            "appearance": ["clean-shaven", "black turtleneck", "gleam eyes"],
            "likeness_claim": "inspired-by reference only; no exact-face claim",
        }
        parts = {
            "identity_persona": _component("Steve Jobs-inspired Stanford-era presentation persona; no exact-face claim"),
            "reference_stills": _component("prior-chat stills are references only; not local package assets"),
            "sculpt_model": _component("lifelike photoreal target; model asset NOT BUILT"),
            "skin_materials": _component("realistic skin material target; NOT BUILT"),
            "hair": _component("natural hair target; NOT BUILT"),
            "beard": _component("ABSENT by clean-shaven identity specification", required=False),
            "clothing": _component("black turtleneck; cloth asset NOT BUILT"),
            "eyes_gleam_rig": _component("subtle eye catchlight/gleam target; NOT BUILT"),
            "ears": _component("anatomical ears target; NOT BUILT"),
            "hands": _component("anatomical hands target; NOT BUILT"),
            "gestures": _component("restrained presentation gestures; NOT BUILT"),
            "full_body_rig": _component("full-body rig target; NOT BUILT"),
            "facial_lipsync": _component("facial animation/lip-sync target; NOT BUILT"),
            "voice_direction_consent": _component("voice disabled; consent PENDING; no voice clone"),
            "local_inference_persona": _component("Ollama local inference persona adapter; NOT VALIDATED"),
            "provenance_manifest": _component("append-only hash-chained local ledger"),
            "version_hash": _component("semantic version + SHA-256 package digest; generated on local package write"),
        }
        permission = {"likeness": "PENDING", "voice": "PENDING", "granted": False}
    elif channel == "aristotle":
        persona = {
            "era": "ancient Greek elder philosopher",
            "appearance": ["elder", "full body", "himation", "beard", "gleam eyes"],
            "likeness_claim": "historical interpretation only; exact face and voice unknown",
        }
        parts = {
            "identity_persona": _component("Aristotle historical interpretation; no exact-face claim"),
            "reference_stills": _component("prior-chat still is reference only; not a local package asset"),
            "sculpt_model": _component("lifelike photoreal full-body target; model asset NOT BUILT"),
            "skin_materials": _component("realistic elder skin material target; NOT BUILT"),
            "hair": _component("natural elder hair target; NOT BUILT"),
            "beard": _component("historical elder beard required by specification; NOT BUILT", required=True),
            "clothing": _component("himation required; cloth asset NOT BUILT", required=True),
            "eyes_gleam_rig": _component("subtle eye catchlight/gleam target; NOT BUILT"),
            "ears": _component("anatomical ears target; NOT BUILT"),
            "hands": _component("anatomical hands target; NOT BUILT"),
            "gestures": _component("measured philosophical gestures; NOT BUILT"),
            "full_body_rig": _component("full-body rig required; NOT BUILT"),
            "facial_lipsync": _component("facial animation/lip-sync target; NOT BUILT"),
            "voice_direction_consent": _component("voice disabled; exact voice unknown; consent OFF"),
            "local_inference_persona": _component("Ollama local inference persona adapter; NOT VALIDATED"),
            "provenance_manifest": _component("append-only hash-chained local ledger"),
            "version_hash": _component("semantic version + SHA-256 package digest; generated on local package write"),
        }
        permission = {"likeness": "UNKNOWN_NOT_GRANTED", "voice": "UNKNOWN_NOT_GRANTED", "granted": False}
    else:
        raise ValueError(f"unsupported channel: {channel}")
    return {
        "schema": "heavenzfire.avatar-package.v1",
        "owner": "Zachary Dakota Hulse",
        "builder": "GPT",
        "conductor": "Muse",
        "channel": channel,
        "version": "0.1.0-spec",
        "persona": persona,
        "components": parts,
        "component_order": list(COMPONENTS),
        "permission": permission,
        "voice_consent": {"enabled": False, "default": "OFF", "revocable": True},
        "claims": {"exact_face": False, "exact_voice": False},
        "rejected_style_tags": ["cheese", "cartoon", "3d-animation", "3d animation"],
        "asset_state": "SPEC_ONLY_NO_LOCAL_ASSETS",
        "production_blocked": True,
    }

def canonical_json(value: dict) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")

def package_digest(package_dir: Path) -> str:
    digest = hashlib.sha256()
    for path in sorted(p for p in package_dir.rglob("*") if p.is_file() and p.name != "package.sha256"):
        rel = path.relative_to(package_dir).as_posix().encode()
        digest.update(len(rel).to_bytes(4, "big")); digest.update(rel)
        data = path.read_bytes()
        digest.update(len(data).to_bytes(8, "big")); digest.update(data)
    return digest.hexdigest()

def write_package_spec(channel: str, package_dir: Path) -> str:
    """Write a manifest-only SPEC package. Does not generate missing model/rig/media assets."""
    package_dir.mkdir(parents=True, exist_ok=True)
    manifest = build_manifest(channel)
    (package_dir / "manifest.json").write_bytes(canonical_json(manifest))
    digest = package_digest(package_dir)
    (package_dir / "package.sha256").write_text(digest + "\n", encoding="ascii")
    return digest
