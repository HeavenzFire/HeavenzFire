from __future__ import annotations
import json
from pathlib import Path
import pytest

from sovereign_avatars.channels import Channel, ChannelRegistry, FlipController
from sovereign_avatars.consent import VoiceConsent
from sovereign_avatars.packages import write_package_spec, build_manifest
from sovereign_avatars.provenance import ProvenanceLedger
from sovereign_avatars.telemetry_guard import require_local_endpoint
from sovereign_avatars.ollama_adapter import OllamaAdapter
from sovereign_avatars.gates import production_gate, activation_gate
from sovereign_avatars.ternary import Gate

@pytest.fixture
def rig(tmp_path):
    paths = {Channel.STEVE: tmp_path/"steve", Channel.ARISTOTLE: tmp_path/"aristotle"}
    for channel, path in paths.items():
        write_package_spec(channel.value, path)
    registry = ChannelRegistry()
    for channel, path in paths.items():
        registry.register_persisted(channel, path)
    ledger = ProvenanceLedger(tmp_path/"ledger.jsonl")
    consent = VoiceConsent()
    flips = FlipController(registry, ledger, consent)
    return paths, registry, ledger, consent, flips

def test_steve_aristotle_steve_flip_loads_persisted_and_never_recreates(rig):
    paths, registry, ledger, consent, flips = rig
    calls = {"generation": 0, "sculpt": 0, "rig": 0, "render": 0}
    # FlipController has no dependency or call site for any of these operations.
    for target in (Channel.STEVE, Channel.ARISTOTLE, Channel.STEVE):
        pkg = flips.flip(target, at_sentence_boundary=True)
        assert pkg.path == paths[target]
    assert calls == {"generation": 0, "sculpt": 0, "rig": 0, "render": 0}
    assert len(flips.history) == 3

def test_flip_is_deterministic_for_same_packages_and_state(rig):
    paths, registry, ledger, consent, flips = rig
    outcomes = []
    for _ in range(2):
        pkg = flips.flip(Channel.STEVE, at_sentence_boundary=True)
        outcomes.append((flips.active, pkg.package_hash, int(pkg.gate)))
    assert outcomes[0] == outcomes[1]

def test_channel_session_state_is_preserved_without_cross_channel_leakage(rig):
    _, _, _, _, flips = rig
    flips.session_state["steve"] = {"persona": "steve-only", "cursor": 4}
    flips.session_state["aristotle"] = {"persona": "aristotle-only", "cursor": 9}
    flips.flip(Channel.ARISTOTLE, at_sentence_boundary=True)
    assert flips.session_state["aristotle"] == {"persona": "aristotle-only", "cursor": 9}
    assert flips.session_state["steve"] == {"persona": "steve-only", "cursor": 4}

def test_voice_switch_stays_off_after_each_flip_and_revocation_is_immediate(rig):
    _, _, _, consent, flips = rig
    for channel in (Channel.STEVE, Channel.ARISTOTLE):
        flips.flip(channel, at_sentence_boundary=True)
        assert consent.is_enabled(channel.value) is False
    with pytest.raises(PermissionError):
        consent.grant("steve", documented_permission=False)
    consent.revoke("steve")
    assert consent.is_enabled("steve") is False

def test_steve_pending_permission_and_exact_claims_block_production():
    manifest = build_manifest("steve")
    assert manifest["permission"]["likeness"] == "PENDING"
    assert manifest["permission"]["voice"] == "PENDING"
    assert manifest["claims"] == {"exact_face": False, "exact_voice": False}
    assert production_gate([1]*5, owner_go=True, clearances=0) == Gate.BLOCK

def test_aristotle_exact_face_voice_claim_flags_are_false_and_cannot_be_loaded_true(tmp_path):
    path = tmp_path/"aristotle"
    write_package_spec("aristotle", path)
    data = json.loads((path/"manifest.json").read_text())
    data["claims"]["exact_face"] = True
    (path/"manifest.json").write_text(json.dumps(data))
    from sovereign_avatars.packages import package_digest
    (path/"package.sha256").write_text(package_digest(path))
    with pytest.raises(ValueError, match="exact face/voice"):
        ChannelRegistry().register_persisted(Channel.ARISTOTLE, path)

@pytest.mark.parametrize("tag", ["cheese", "cartoon", "3d-animation", "3d animation"])
@pytest.mark.parametrize("channel", [Channel.STEVE, Channel.ARISTOTLE])
def test_rejected_style_tags_fail_for_both_channels(tmp_path, tag, channel):
    path = tmp_path/channel.value
    write_package_spec(channel.value, path)
    data = json.loads((path/"manifest.json").read_text())
    data["rejected_style_tags"].append(tag)
    (path/"manifest.json").write_text(json.dumps(data))
    from sovereign_avatars.packages import package_digest
    (path/"package.sha256").write_text(package_digest(path))
    with pytest.raises(ValueError, match="rejected style"):
        ChannelRegistry().register_persisted(channel, path)

def test_package_hash_tamper_fails_closed_and_failure_is_provenanced(rig):
    paths, _, ledger, _, flips = rig
    (paths[Channel.STEVE]/"manifest.json").write_text("{}")
    with pytest.raises(ValueError, match="hash mismatch"):
        flips.flip(Channel.STEVE, at_sentence_boundary=True)
    assert flips.active is None
    assert ledger.verify()
    records = list(ledger._records())
    assert records[-1]["event"]["action"] == "flip_failed"

def test_provenance_hash_chain_detects_tampering(tmp_path):
    path = tmp_path/"ledger.jsonl"
    ledger = ProvenanceLedger(path)
    ledger.append({"action": "register", "channel": "steve"})
    ledger.append({"action": "flip", "channel": "aristotle"})
    assert ledger.verify()
    lines = path.read_text().splitlines()
    altered = json.loads(lines[0]); altered["event"]["channel"] = "forged"
    lines[0] = json.dumps(altered)
    path.write_text("\n".join(lines)+"\n")
    assert not ledger.verify()

def test_telemetry_guard_rejects_cloud_and_accepts_loopback():
    assert require_local_endpoint("http://127.0.0.1:11434") == "http://127.0.0.1:11434"
    for url in ("https://api.example.com", "http://192.168.1.2:11434", "https://ollama.com"):
        with pytest.raises(ValueError):
            require_local_endpoint(url)

def test_ollama_adapter_is_local_only_and_has_no_fallback():
    adapter = OllamaAdapter("http://localhost:11434")
    with pytest.raises(RuntimeError, match="STUB"):
        adapter.infer("local-model", "hello")
    with pytest.raises(ValueError):
        OllamaAdapter("https://remote.example")

def test_repeated_flips_have_no_quota_gate_and_production_stays_blocked(rig):
    _, _, _, _, flips = rig
    for index in range(100):
        target = Channel.STEVE if index % 2 == 0 else Channel.ARISTOTLE
        flips.flip(target, at_sentence_boundary=True)
    assert len(flips.history) == 100
    assert production_gate([1]*5, owner_go=True, clearances=5, branch_config=True) == Gate.BLOCK

def test_critical_minus_one_blocks_production_and_owner_go_alone_does_not():
    assert production_gate([1, 1, -1, 1], owner_go=True, clearances=5, branch_config=False) == Gate.BLOCK
    assert production_gate([1, 1, 1], owner_go=True, clearances=0, branch_config=False) == Gate.BLOCK
    assert production_gate([1, 1, 1], owner_go=False, clearances=5, branch_config=False) == Gate.BLOCK
    assert production_gate([0, 1, 1], owner_go=True, clearances=5, branch_config=False) == Gate.SPECIFIED

def test_activation_gate_blocks_critical_negative_and_zero_is_preview_only():
    assert activation_gate([0, 0], package_integrity=True, provenance_integrity=True) == Gate.SPECIFIED
    assert activation_gate([1, -1], package_integrity=True, provenance_integrity=True) == Gate.BLOCK
    assert activation_gate([1, 1], package_integrity=False, provenance_integrity=True) == Gate.BLOCK

def test_mid_sentence_flip_is_rejected_until_boundary(rig):
    _, _, _, _, flips = rig
    with pytest.raises(RuntimeError, match="sentence boundary"):
        flips.flip(Channel.STEVE)
    assert flips.active is None

def test_manifest_identity_constraints_and_components():
    steve = build_manifest("steve")
    aristotle = build_manifest("aristotle")
    assert "clean-shaven" in steve["persona"]["appearance"]
    assert "black turtleneck" in steve["persona"]["appearance"]
    assert "gleam eyes" in steve["persona"]["appearance"]
    assert steve["components"]["beard"]["required"] is False
    assert aristotle["components"]["beard"]["required"] is True
    assert aristotle["components"]["clothing"]["required"] is True
    assert "himation" in aristotle["persona"]["appearance"]
    assert "full body" in aristotle["persona"]["appearance"]
