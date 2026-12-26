# HF-QAVE-GMIS-001-P0

Pilot only. Quantum advantage is NOT DEMONSTRATED.

The P0 pilot creates nine seeded Gyroid-slice MIS graphs at n=8, 12, and 16; compares a NumPy greedy/restart/local-improvement baseline with exact bitset branch-and-bound; and validates p=1 QAOA using a classical statevector simulator, COBYLA, three seeded starts, up to 30 evaluations per start, and 2,048 samples per evaluation.

Install: python -m pip install numpy scipy
Tests: PYTHONPATH=heavenzfire-qave/src python -m unittest discover -s heavenzfire-qave/tests -v
Pilot: PYTHONPATH=heavenzfire-qave/src python heavenzfire-qave/src/run_pilot.py --output heavenzfire-qave/results/pilot.csv

The CSV records measured CPU timings for the machine running the pilot. Simulator time is not QPU time. QPU fields remain PENDING_NOT_EXECUTED and speedup remains NOT_COMPUTABLE_NO_QPU. No provider, credentials, network calls, payments, contact, or telemetry are used. The confirmation study at 24/32/40 vertices is not part of this pilot. A simulator result cannot establish quantum advantage.
