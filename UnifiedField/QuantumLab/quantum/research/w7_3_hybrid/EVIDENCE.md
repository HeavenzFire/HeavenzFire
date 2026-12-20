# W7-3 evidence ledger

- Repository: \`HeavenzFire/HeavenzFire\`
- Branch: \`worker/w7-3-quantum-hybrid-20261214\`
- Scope: NumPy rotated planar d=3 CSS code with perfect syndrome readout; QAOA MaxCut; diagonal-Ising VQE.
- Runtime: offline-capable; NumPy only; no external runtime calls.
- Test command: \`python -m unittest UnifiedField.QuantumLab.quantum.research.w7_3_hybrid.test_hybrid -v\`
- CI workflow: \`.github/workflows/w7-3-quantum-hybrid.yml\`
- Validation: GitHub Actions run 49402306110 completed SUCCESS on commit `2b3847b74b7b775c83c8a533f7148f4d428d96f3`; all 8 unit tests passed (Python 3.12, NumPy 2.5.5). The first run exposed a logical-operator attribute omission and an overly strict test expectation; both were corrected, then the suite passed. A subsequent evidence-only commit will trigger another CI run.
- Physical quantum hardware: not used.
- Quantum advantage: not claimed.
- Review gates: GPT implementation; Muse independent verification; Zach approval; no merge to \`main\` by this worker.
