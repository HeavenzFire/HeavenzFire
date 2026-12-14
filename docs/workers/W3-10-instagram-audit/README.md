# W3-10 Instagram Audit

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** worker/W3-10-instagram-audit  
**Scope:** Read-only audit framework for Zach/Sophia Instagram presence.

## Safety boundary

This worker audits only public profile/content evidence and data explicitly supplied by the account owner. It does not authenticate to Instagram, collect credentials, access private accounts or messages, follow, unfollow, like, comment, message, publish, or automate engagement. It does not scrape authenticated pages or bypass platform restrictions. It cannot infer a shadowban from low reach.

## Contents

- [Audit framework](audit-framework.md)
- [Metrics and scoring implementation](../../../../src/heavenzfire_instagram_audit/metrics.py)
- [Event schema](schemas/instagram-audit-event.schema.json)
- [Evidence manifest template](evidence/manifest.template.json)
- [Tests](../../../../tests/test_instagram_audit.py)

## Local verification

From the repository root:

```bash
PYTHONPATH=src python3 -m unittest discover -s tests -p 'test_instagram_audit.py' -v
python3 -m json.tool docs/workers/W3-10-instagram-audit/schemas/instagram-audit-event.schema.json >/dev/null
python3 -m json.tool docs/workers/W3-10-instagram-audit/evidence/manifest.template.json >/dev/null
```

The test suite uses only the Python standard library. Passing tests validate this local framework, not Instagram account state or platform recommendation status.

## Approval state

GPT implementation is branch-only. Muse verification and Zach approval remain independent pending gates. No merge to main is authorized by this artifact.
