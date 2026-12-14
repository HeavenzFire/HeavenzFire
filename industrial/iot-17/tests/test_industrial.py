import unittest

from heavenzfire_industrial import (
    ModbusTcpReadAdapter, NetworkSegmentationPolicy, OpcUaReadOnlyAdapter,
    PlcSimulator, ProtocolError, ProtocolPolicy,
)


def modbus_read_request(start=1, quantity=2, function=3):
    return (b"\x12\x34\x00\x00\x00\x06\x01" + bytes([function]) +
            start.to_bytes(2, "big") + quantity.to_bytes(2, "big"))


class IndustrialSafetyTests(unittest.TestCase):
    def setUp(self):
        self.sim = PlcSimulator()

    def test_modbus_read_holding_registers_response(self):
        response = ModbusTcpReadAdapter(self.sim).handle_read_request(modbus_read_request())
        self.assertEqual(response[:7], b"\x12\x34\x00\x00\x00\x07\x01")
        self.assertEqual(response[7:], b"\x03\x04\x00\xfa\x00\x01")

    def test_modbus_write_function_fails_closed(self):
        with self.assertRaisesRegex(ProtocolError, "only read"):
            ModbusTcpReadAdapter(self.sim).handle_read_request(modbus_read_request(function=6))

    def test_modbus_rejects_bad_mbap_and_lengths(self):
        adapter = ModbusTcpReadAdapter(self.sim)
        for frame in (b"", modbus_read_request()[:-1], b"\x12\x34\x00\x01\x00\x06\x01\x03\x00\x01\x00\x02"):
            with self.subTest(frame=frame), self.assertRaises(ProtocolError):
                adapter.handle_read_request(frame)

    def test_modbus_quantity_bounds_and_unknown_register(self):
        adapter = ModbusTcpReadAdapter(self.sim)
        for frame in (modbus_read_request(quantity=0), modbus_read_request(quantity=126), modbus_read_request(start=99)):
            with self.subTest(frame=frame), self.assertRaises(ProtocolError):
                adapter.handle_read_request(frame)

    def test_opcua_facade_is_read_only(self):
        adapter = OpcUaReadOnlyAdapter(self.sim)
        self.assertEqual(adapter.read_value("ns=2;s=Line1.Temperature"), 25.0)
        self.assertFalse(hasattr(adapter, "write_value"))
        with self.assertRaises(ProtocolError):
            adapter.read_value("ns=2;s=Missing")

    def test_policy_denies_by_default_and_all_writes(self):
        policy = ProtocolPolicy()
        self.assertFalse(policy.permits("modbus-tcp", "read"))
        self.assertFalse(policy.permits("opc-ua", "read"))
        self.assertFalse(ProtocolPolicy(True, True, True).permits("modbus-tcp", "write"))

    def test_segmentation_deny_default_and_private_allowlist(self):
        deny = NetworkSegmentationPolicy()
        self.assertFalse(deny.permits("192.168.10.20"))
        allow = NetworkSegmentationPolicy(("192.168.10.0/24",))
        self.assertTrue(allow.permits("192.168.10.20"))
        self.assertFalse(allow.permits("192.168.11.20"))
        self.assertFalse(allow.permits("8.8.8.8"))

    def test_segmentation_rejects_public_cidr_configuration(self):
        with self.assertRaises(ValueError):
            NetworkSegmentationPolicy(("8.8.8.0/24",))


if __name__ == "__main__":
    unittest.main()
