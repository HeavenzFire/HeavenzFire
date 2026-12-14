# W3-5 — Metered energy-accounting rebuild

**Branch:** \`worker/W3-5-free-energy-metered-rebuild\`  
**Scope:** metering plan, auditable energy balance, uncertainty-aware adjudication, event validation, synthetic/reference tests.

## Evidence boundary
This software does not demonstrate free energy, over-unity operation, physical performance, or a violation of conservation laws. All committed fixtures are synthetic/reference data. A synthetic positive case tests only whether the decision function handles a positive input correctly.

## Run locally
Python 3.10+, standard library only:

\`\`\`bash
python -m unittest discover -s W3-5/tests -v
python W3-5/scripts/run_reference.py
\`\`\`

## Accounting rules
Count every energy flow crossing the declared boundary: electrical active energy, thermal, optical, RF, mechanical, chemical, other, and depletion of stored energy. Increase in stored energy is accounted as output/inventory accumulation. Do not double-count internal transfers. An incomplete boundary returns \`ABSTAIN\`.

Decision statuses:
- \`POSITIVE_BALANCE_OBSERVED\`: lower expanded-uncertainty bound > 0; still requires boundary audit and independent replication.
- \`ENERGY_DEFICIT\`: upper bound < 0 for the tested condition and declared boundary.
- \`INCONCLUSIVE\`: uncertainty interval includes zero.
- \`ABSTAIN\`: incomplete boundary or invalid measurement metadata.

## Metering plan
Use a calibrated power analyzer that measures active power, phase and harmonics; synchronized voltage/current sampling; traceable timebase; calibrated calorimetry/heat-flux and temperature channels; optical radiometry; frequency-appropriate RF instrumentation; mechanical torque/speed or force/displacement measurement; and characterized stored-energy state. Select ranges only after the candidate envelope is documented. RMS voltage × RMS current is not a substitute for real power.

Controls: instrument-only, empty-system, known-load, known-generator, dummy-device, powered-off and independent-meter-chain. Randomize device IDs through an independent custodian; freeze analysis/exclusion criteria before unblinding; retain failed, aborted, missing and negative runs.

Uncertainty: document Type A/Type B terms, calibration certificates, resolution, phase, synchronization, sampling, heat leakage, environmental variation, storage-state uncertainty and covariance. Report coverage factor and method; k=2 is not automatically 95% without justified assumptions.

## Candidate classes
Thermoelectric, photovoltaic, RF harvesters, inductive/resonant converters, motor-generator claims, flywheels, batteries/electrochemical systems, ambient thermal harvesters, piezoelectric systems and hybrid harvesters. This taxonomy is not endorsement.

## Safety
No energization is authorized by this repository. Before physical work require qualified personnel and site-specific review for electrical shock/arc, stored energy, batteries/fire, thermal burns, RF exposure, EMC, rotating machinery and pressure hazards. Apply locally adopted standards and manufacturer limits.

## Limitations
No hardware drivers, instrument acquisition, calibration certificates or physical sensor data are included. JSONL append is application-level append-only, not tamper-proof or signed. Covariance input is a variance contribution interface, not a complete covariance-matrix validator. Physical validation and independent review remain pending.
