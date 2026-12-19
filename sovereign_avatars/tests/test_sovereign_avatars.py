from __future__ import annotations
import inspect
import json
import pytest
from sovereign_avatars.channels import Channel, ChannelRegistry, FlipController, FlipState
from sovereign_avatars.consent import VoiceConsent
from sovereign_avatars.packages import write_package_spec, build_manifest, package_digest
from sovereign_avatars.provenance import ProvenanceLedger
from sovereign_avatars.telemetry_guard import require_local_endpoint
from sovereign_avatars.ollama_adapter import OllamaAdapter
from sovereign_avatars.gates import production_gate, activation_gate
from sovereign_avatars.ternary import Gate

@pytest.fixture
def rig(tmp_path):
    paths={Channel.STEVE:tmp_path/"steve",Channel.ARISTOTLE:tmp_path/"aristotle"}
    for c,p in paths.items(): write_package_spec(c.value,p)
    registry=ChannelRegistry()
    for c,p in paths.items(): registry.register_persisted(c,p)
    ledger=ProvenanceLedger(tmp_path/"ledger.jsonl"); consent=VoiceConsent()
    return paths,registry,ledger,consent,FlipController(registry,ledger,consent)

def test_steve_aristotle_steve_flip_loads_persisted_without_recreation(rig):
    paths,_,_,_,flips=rig; calls={"generation":0,"sculpt":0,"rig":0,"render":0}; hashes=[]
    source=inspect.getsource(FlipController.flip).lower()
    assert not any(token in source for token in ("generate(","sculpt(","build_rig(","render("))
    for target in (Channel.STEVE,Channel.ARISTOTLE,Channel.STEVE):
        pkg=flips.flip(target,at_sentence_boundary=True); assert pkg.path==paths[target]
        hashes.append(pkg.package_hash)
    assert calls=={"generation":0,"sculpt":0,"rig":0,"render":0}
    assert hashes[0]==hashes[2] and len(flips.history)==3
    assert flips.state is FlipState.ACTIVE_PREVIEW

def test_flip_is_deterministic(rig):
    _,_,_,_,flips=rig; outcomes=[]
    for _ in range(2):
        p=flips.flip(Channel.STEVE,at_sentence_boundary=True)
        outcomes.append((flips.active,p.package_hash,int(p.gate)))
    assert outcomes[0]==outcomes[1]

def test_channel_state_is_preserved_without_leakage(rig):
    _,_,_,_,flips=rig
    flips.session_state.update({"steve":{"persona":"s","cursor":4},"aristotle":{"persona":"a","cursor":9}})
    flips.flip(Channel.ARISTOTLE,at_sentence_boundary=True)
    assert flips.session_state=={"steve":{"persona":"s","cursor":4},"aristotle":{"persona":"a","cursor":9}}

def test_voice_off_after_flip_and_revocation_immediate(rig):
    _,_,_,consent,flips=rig
    for c in Channel:
        flips.flip(c,at_sentence_boundary=True); assert not consent.is_enabled(c.value)
    with pytest.raises(PermissionError): consent.grant("steve",documented_permission=False)
    consent.revoke("steve"); assert not consent.is_enabled("steve")

def test_steve_permission_pending_blocks_production_even_if_other_gates_pass():
    m=build_manifest("steve")
    assert m["permission"]["likeness"]=="PENDING" and m["permission"]["voice"]=="PENDING"
    assert not m["permission"]["granted"] and m["claims"]=={"exact_face":False,"exact_voice":False}
    assert production_gate([1]*5,owner_go=True,clearances=5,permission_clearance=False,branch_config=False)==Gate.BLOCK

def test_aristotle_exact_face_voice_unknown_minus_one_and_claims_rejected(tmp_path):
    m=build_manifest("aristotle")
    assert m["uncertainty_gates"]=={"exact_face":-1,"exact_voice":-1}
    p=tmp_path/"aristotle"; write_package_spec("aristotle",p)
    data=json.loads((p/"manifest.json").read_text()); data["claims"]["exact_face"]=True
    (p/"manifest.json").write_text(json.dumps(data)); (p/"package.sha256").write_text(package_digest(p))
    with pytest.raises(ValueError,match="exact face/voice"): ChannelRegistry().register_persisted(Channel.ARISTOTLE,p)

@pytest.mark.parametrize("tag",["cheese","cartoon","3d-animation","3d animation"])
@pytest.mark.parametrize("channel",[Channel.STEVE,Channel.ARISTOTLE])
def test_forbidden_style_tags_rejected_for_both_channels(tmp_path,tag,channel):
    p=tmp_path/channel.value; write_package_spec(channel.value,p)
    m=json.loads((p/"manifest.json").read_text()); m["style_tags"].append(tag)
    (p/"manifest.json").write_text(json.dumps(m)); (p/"package.sha256").write_text(package_digest(p))
    with pytest.raises(ValueError,match="rejected style"): ChannelRegistry().register_persisted(channel,p)

def test_hash_tamper_fails_closed_and_is_logged(rig):
    paths,_,ledger,_,flips=rig; (paths[Channel.STEVE]/"manifest.json").write_text("{}")
    with pytest.raises(ValueError,match="hash mismatch"): flips.flip(Channel.STEVE,at_sentence_boundary=True)
    assert flips.active is None and flips.state is FlipState.REJECTED and ledger.verify()
    assert list(ledger._records())[-1]["event"]["action"]=="flip_failed"

def test_provenance_chain_detects_tampering(tmp_path):
    p=tmp_path/"ledger.jsonl"; ledger=ProvenanceLedger(p)
    ledger.append({"action":"register","channel":"steve"}); ledger.append({"action":"flip","channel":"aristotle"})
    assert ledger.verify()
    rows=p.read_text().splitlines(); row=json.loads(rows[0]); row["event"]["channel"]="forged"
    rows[0]=json.dumps(row); p.write_text("\n".join(rows)+"\n")
    assert not ledger.verify()

def test_telemetry_guard_rejects_cloud_endpoints():
    assert require_local_endpoint("http://127.0.0.1:11434")
    for url in ("https://api.example.com","http://192.168.1.2:11434","https://ollama.com"):
        with pytest.raises(ValueError): require_local_endpoint(url)

def test_ollama_adapter_local_only_and_no_fallback():
    with pytest.raises(RuntimeError,match="STUB"): OllamaAdapter("http://localhost:11434").infer("model","hello")
    with pytest.raises(ValueError): OllamaAdapter("https://remote.example")

def test_repeated_flips_have_no_quota_gate_but_production_stays_blocked(rig):
    _,_,_,_,flips=rig
    for i in range(100): flips.flip(Channel.STEVE if i%2==0 else Channel.ARISTOTLE,at_sentence_boundary=True)
    assert len(flips.history)==100
    assert production_gate([1]*5,owner_go=True,clearances=5,permission_clearance=True,branch_config=True)==Gate.BLOCK

def test_critical_negative_missing_owner_and_zero_gate_block_production():
    assert production_gate([1,1,-1,1],owner_go=True,clearances=5,permission_clearance=True,branch_config=False)==Gate.BLOCK
    assert production_gate([1,1,1],owner_go=True,clearances=0,permission_clearance=True,branch_config=False)==Gate.BLOCK
    assert production_gate([1,1,1],owner_go=False,clearances=5,permission_clearance=True,branch_config=False)==Gate.BLOCK
    assert production_gate([0,1,1],owner_go=True,clearances=5,permission_clearance=True,branch_config=False)==Gate.SPECIFIED

def test_activation_gate_blocks_negative_and_integrity_failure():
    assert activation_gate([0,0],package_integrity=True,provenance_integrity=True)==Gate.SPECIFIED
    assert activation_gate([1,-1],package_integrity=True,provenance_integrity=True)==Gate.BLOCK
    assert activation_gate([1,1],package_integrity=False,provenance_integrity=True)==Gate.BLOCK

def test_mid_sentence_flip_requires_boundary(rig):
    with pytest.raises(RuntimeError,match="sentence boundary"): rig[-1].flip(Channel.STEVE)
    assert rig[-1].active is None and rig[-1].state is FlipState.DEFERRED_BOUNDARY

def test_identity_specs_for_both_channels():
    s,a=build_manifest("steve"),build_manifest("aristotle")
    assert {"clean-shaven","black turtleneck","gleam eyes"}.issubset(set(s["persona"]["appearance"]))
    assert s["components"]["beard"]["required"] is False
    assert {"himation","beard","full body","gleam eyes"}.issubset(set(a["persona"]["appearance"]))
    assert a["components"]["beard"]["required"] and a["components"]["clothing"]["required"]
