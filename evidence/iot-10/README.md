# IOT-10 evidence ledger

Evidence is generated per run under \`YYYYMMDDTHHMMSSZ/\`. Never store secrets,
tokens, Wi-Fi credentials, full home addresses, or raw personally identifying
sensor streams. Hash raw evidence and record repository, branch, exact commit,
runner identity, UTC time, command, and result.

Current implementation status: planning engine and unit-test source committed on a
worker branch. No device pairing, hardware actuation, network scan, egress test,
or physical-device validation is claimed. Record actual test results only after
a runner executes the committed workflow.
