import math
import pytest
from telematics.obd import decode_pid, decode_dtc, parse_obd_response, parse_dtc_response, OBDParseError
from telematics.store import LocalEventStore
from telematics.service import TelematicsService
from telematics.location import LocationConsent

class FakeAdapter:
    def __init__(self, values): self.values, self.calls = values, []
    def query(self, command):
        self.calls.append(command)
        return self.values[command]

def test_pid_decoders():
    assert decode_pid("0C", "1A F8").value == 1726.0
    assert decode_pid("0D", "28").value == 40.0
    assert decode_pid("05", "5A").value == 50.0
    assert decode_pid("05", "00").value == -40.0
    assert decode_pid("04", "FF").value == 100.0

def test_pid_rejects_bad_lengths_and_unknown_ids():
    for pid, payload in [("0C", "01"), ("0D", "0102"), ("99", "00"), ("0D", "GG")]:
        with pytest.raises(OBDParseError): decode_pid(pid, payload)

def test_full_frame_and_mismatch_rejection():
    assert parse_obd_response("7E8 41 0C 1A F8", "01", "0C").value == 1726.0
    with pytest.raises(OBDParseError): parse_obd_response("7E8 41 0D 28", "01", "0C")
    with pytest.raises(OBDParseError): parse_obd_response("NO DATA", "01", "0C")

def test_dtc_decode_and_padding():
    assert decode_dtc("01 33 00 00") == ["P0133"]
    assert parse_dtc_response("43 01 33 00 00") == ["P0133"]
    assert decode_dtc("00 00") == []
    with pytest.raises(OBDParseError): decode_dtc("01")

def test_service_read_only_and_local_store():
    store = LocalEventStore()
    adapter = FakeAdapter({"010C": "1A F8", "03": "43 01 33"})
    svc = TelematicsService(store, adapter)
    assert svc.read_pid("010C")["value"] == 1726.0
    assert svc.read_dtc() == ["P0133"]
    assert adapter.calls == ["010C", "03"]
    with pytest.raises(PermissionError): svc.read_pid("04")
    assert len(store.events()) == 2
    store.close()

def test_location_disabled_by_default_and_revocable():
    loc = LocationConsent()
    assert not loc.enabled
    with pytest.raises(PermissionError): loc.accept_fix(1, 2)
    with pytest.raises(PermissionError): loc.grant(False)
    loc.grant(True)
    assert loc.accept_fix(10, 20) == (10.0, 20.0)
    loc.revoke()
    with pytest.raises(PermissionError): loc.accept_fix(10, 20)

def test_location_and_identifiers_rejected_from_persistent_events():
    store = LocalEventStore()
    for payload in ({"latitude": 10.0}, {"longitude": 20.0}, {"vin": "TEST"}, {"device_id": "x"}):
        with pytest.raises(ValueError): store.append("event", payload)
    store.close()

def test_json_nan_rejected():
    store = LocalEventStore()
    with pytest.raises(ValueError): store.append("event", {"engine_rpm": math.nan})
    store.close()

def test_service_accepts_headered_ecu_response():
    store = LocalEventStore()
    adapter = FakeAdapter({"010C": "7E8 41 0C 1A F8"})
    svc = TelematicsService(store, adapter)
    assert svc.read_pid("010C")["value"] == 1726.0
    store.close()
