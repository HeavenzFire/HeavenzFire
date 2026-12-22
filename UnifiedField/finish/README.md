# Unified Field compound finish

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

This branch selectively compounds current-main work with the reconciled Christmas proof, 30-component registry, sovereign claims guard, Tesla numerical emulation, sponsor/safeguarding packets, peaceful-systems packet, and war-spending audit. The source branches remain separate and untouched.

## Exact test commands

Run from repository root with Node.js (built-in test runner; no npm install):

```sh
node --test UnifiedField/registry/registry.test.mjs
node --test UnifiedField/AgentHive/online/swarm16.test.mjs
node --test UnifiedField/AgentHive/online/proof.test.mjs
node UnifiedField/AgentHive/online/proof-verify.mjs
node --test services/sovereign-pilot/claims-guard.test.mjs
node --test UnifiedField/finish/evidence-gates.test.mjs UnifiedField/finish/network-policy.test.mjs
```

Run Python suites from repository root (NumPy is required for the Tesla emulation):

```sh
python -m unittest discover -s labs/tesla_mesh -p "test_emulator.py" -v
python -m unittest discover -s tests -p "test_war_spending_audit.py" -v
```

The integration branch currently records **zero executed tests** and **zero CI runs**. The commands above are ready to run from a checked-out copy. Do not report a pass until the exact command, environment, revision, and output are recorded.

## Evidence boundaries

- Registry: 30 declared components; five marked measured-in-repo, 22 briefed-not-collected, three local-only-unprobed; one mutual verifier warning remains.
- Swarm16: 16 logical role definitions, not 16 live LLMs. Dispatch entries are not worker execution.
- Proof: 12/12, 28/28, and 8/8 are historical reported results, not reruns on this branch.
- Revenue: $0 owner-reported baseline; no independent transaction-ledger reconciliation.
- Impact: no lives-saved or families-served claim.
- Local core, TUF host audit, and actual host egress: unproven / not run.
- Tesla: numerical emulation only; no physical measurement.
- War audit: software and illustrative fixtures only; no reconciled public-spending dataset.
- Sponsor and peaceful-systems packets: drafts only; no contact, send, intake, funding, pilot, or deployment authorized.

## Self-hosted boundary

The included source modules are intended to remain local and dependency-light. A static source scan test rejects common outbound client primitives. That source check is not a firewall measurement, packet capture, or proof of zero runtime egress on the user's machine.

See [integration report](./INTEGRATION-REPORT.md), [machine-readable manifest](./integration-manifest.json), and [lab null register](./lab-null-register.json).
