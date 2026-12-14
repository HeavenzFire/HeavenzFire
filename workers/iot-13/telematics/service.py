"""Read-only telematics orchestration; no vehicle-control API exists."""
from dataclasses import asdict
from .obd import decode_pid
from .store import LocalEventStore

READ_ONLY_REQUESTS = {"0104": ("01", "04"), "0105": ("01", "05"), "010C": ("01", "0C"), "010D": ("01", "0D")}

class TelematicsService:
    def __init__(self, store: LocalEventStore, adapter):
        self.store, self.adapter = store, adapter

    def read_pid(self, request: str) -> dict:
        request = request.replace(" ", "").upper()
        if request not in READ_ONLY_REQUESTS:
            raise PermissionError("request is not in the read-only OBD allowlist")
        mode, pid = READ_ONLY_REQUESTS[request]
        response = self.adapter.query(request)
        if isinstance(response, str) and response.strip().upper().startswith(f"{int(mode,16)+0x40:02X} {pid}"):
            from .obd import parse_obd_response
            reading = parse_obd_response(response, mode, pid)
        else:
            reading = decode_pid(pid, response)
        data = asdict(reading)
        self.store.append("obd_reading", {reading.name: reading.value})
        return data

    def read_dtc(self) -> list[str]:
        from .obd import parse_dtc_response
        raw = self.adapter.query("03")
        codes = parse_dtc_response(raw)
        self.store.append("dtc_read", {"dtc_codes": codes})
        return codes
