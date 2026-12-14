IOT-3 evidence record

Repository: HeavenzFire/HeavenzFire
Branch: worker/iot-3-device-identity-ota-20261214
Scope: Zach-owned devices only. No discovery, enrollment, flashing, or third-party access.
Components: software reference identity; signed identity statements; measured-boot attestation verifier; Ed25519/ML-DSA-65 hybrid verification seam; signed OTA; A/B slot adapter contract; confirmation/rollback; monotonic version interface; deny-by-default egress helper.
Test command: node --test src/device-security/index.test.cjs
Execution: GitHub Actions run 49403108733 completed successfully on commit b00130d72d8c6a20cd4906e748227843ca955961. The seven Node.js test cases passed (workflow step: node --test src/device-security/index.test.cjs).
Hardware validation: NOT RUN. No TPM, secure element, boot ROM, bootloader, hardware counter, flash slot, or firewall was contacted.
Production status: NOT production-certified. Hardware adapters, PQ provider selection, platform secure-boot policy, independent review, and fault-injection remain required.
