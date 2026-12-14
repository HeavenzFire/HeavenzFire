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
        has_full_frame = False
        if isinstance(response, str):
            tokens = response.replace(">", " ").split()
            positive_mode = f"{int(mode, 16) + 0x40:02X}"
            has_full_frame = any(
                tokens[i].upper() == positive_mode and tokens[i + 1].upper() == pid
                for i in range(len(tokens) - 1)
            )
        if has_full_frame:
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
