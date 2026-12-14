# Q6 verification harness

See [Q6 Desktop Migration Verification & Collaborator Load](docs/q6-desktop-migration-verification.md).

Run unit tests:
```powershell
python -m unittest discover -s tests -v
```

Run loopback health checks:
```powershell
python scripts/q6_migration_verify.py --offline --workers 3
python scripts/q6_migration_verify.py --workers 3
```

The verifier probes only explicitly configured loopback URLs. It does not contact hosted AI providers, inspect credentials, modify services, or prove network-wide egress isolation.
