# W3-5 experimental protocol

## Candidate device classes
Thermoelectric generators; photovoltaic devices; RF harvesters; inductive/resonant converters; motor-generator claims; flywheels; batteries/electrochemical systems; ambient thermal harvesters; piezoelectric systems; hybrid harvesters. These are candidate classes for measurement, not endorsements.

## Measurement boundary and equations
Define a physical boundary before testing. Count all energy entering it: electrical active energy, thermal, optical, RF, mechanical, chemical, other measured inputs, and depletion of stored energy. Count energy leaving it and increases in stored energy as outputs/inventory changes. Do not count internal transfers twice.

Electrical active energy: integrate synchronized instantaneous real power, p(t)=v(t)i(t), over time. For sampled data use documented numerical integration and sampling/timebase uncertainty. RMS voltage multiplied by RMS current alone is not real power for arbitrary AC loads.

Thermal energy: use calibrated heat-flow measurement or a validated calorimetric model. Document sensor locations, thermal mass, heat capacity, heat leakage, phase changes and initial/final state. Optical and RF inputs require frequency-/spectrum-appropriate calibrated measurement. Mechanical inputs require torque/speed or force/displacement measurement. Stored-energy changes require initial/final characterization.

## Instrumentation BOM categories
- Power analyzer: active power, phase, harmonics, DC/AC, documented bandwidth and uncertainty.
- Voltage/current channels: calibrated, range-appropriate, isolated where required.
- DAQ/timebase: synchronized channels, traceable timing, raw waveform retention.
- Thermal: calibrated RTDs/thermocouples, heat-flux sensors, characterized calorimeter.
- Optical/RF: calibrated radiometer and frequency-appropriate RF field measurement.
- Mechanical: calibrated torque/speed or force/displacement measurement.
- Storage: battery state characterization, capacitor voltage/capacitance, inductor current/inductance, flywheel inertia/speed.
- Controls: reference source/load, known generator, dummy device, independent measurement chain.
Select exact models and ranges only after the device operating envelope and hazards are known.

## Controls and blinding
Run instrument-only, empty-system, known-load, known-generator, dummy-device, powered-off and independent-chain controls. An independent custodian randomizes device IDs. Operators remain blind where feasible. Freeze analysis code, sample count, exclusion rules and thresholds before unblinding. Preserve all runs, including failed, aborted, negative and inconclusive records.

## Uncertainty
Maintain Type A and Type B budgets: calibration, resolution, phase, sensor loading, sampling, synchronization, timebase, integration, thermal leakage, environmental variation, stored-energy state and repeatability. Include covariance for correlated channels. Report standard and expanded uncertainty, coverage factor, and justified coverage method. Do not imply k=2 always means 95%.

## Falsification and classification
Let D = total output energy - total input energy. If D + U < 0, classify an energy deficit for the tested condition. If D - U > 0, classify only a positive balance observed, pending independent replication and boundary audit. If the interval includes zero, classify inconclusive. If boundary or mandatory channels are incomplete, abstain. A positive balance does not establish a violation of conservation laws.

## Safety gate
This repository authorizes no physical energization. Require qualified personnel, site-specific risk assessment, rated enclosures, isolation/interlocks, verified stored-energy discharge, thermal/fire controls, battery-chemistry controls, RF exposure/EMC review, rotating machinery guarding, and pressure-system inspection as applicable. Establish emergency isolation and abort criteria before any future authorized test. Verify locally adopted standards and current editions with qualified safety personnel.
