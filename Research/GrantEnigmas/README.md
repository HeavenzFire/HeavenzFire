# Grant Enigmas Verification Lab

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Scope:** Independent, reproducible checks of mathematical statements attributed to Robert Edward Grant. This lab does not assume that a numerical coincidence establishes a physical, historical, musical, or consciousness-related explanation.

## Evidence policy

- `+1`: the precisely stated test passes.
- `0`: not testable yet, underspecified, or evidence is missing.
- `-1`: the precisely stated claim fails under its stated assumptions.
- Every result records its inputs, assumptions, units, method, and output.
- A result applies only to the tested proposition. Arithmetic agreement is not causal or historical proof.
- No external data, telemetry, network calls, paid services, or dependencies are required.

## Current work

| Enigma | Current disposition | What is required to finish |
|---|---|---|
| Alpha geometry | 0 UNKNOWN | Exact construction, vertex/angle definitions, coordinates, units, and target identity |
| G-T-C | 0 UNKNOWN | Define G, T, C, their units, equation, and independent physical measurements |
| Quasi-prime music | 0 UNKNOWN | Define quasi-prime set, mapping to pitches/rhythm, tuning, score, and audible comparison protocol |
| Wave Matrix (pi/e/phi/sqrt(10)) | 0 UNKNOWN | Publish matrix entries, operations, normalization, target outputs, and tolerance before testing |
| Pyramid 432 | 0 UNKNOWN | Specify which pyramid, measured dimensions, units, uncertainty, and the claimed 432 relationship |
| Consciousness | 0 UNKNOWN | Operational definition, measurable outcomes, controls, preregistered protocol, and independent replication |

These are not negative judgments on the ideas. They are abstentions because no reproducible proposition or source dataset is included yet.

## Checks implemented

1. 7,200 × 12 = 86,400.
2. 2,592,000 ÷ 7,200 = 360.
3. `86400 * (sqrt(pi) - 1)` is approximately 66,740.0127, not 86,400.
4. `G / (sqrt(pi) - 1) * 10^4` retains the physical dimensions of G when the other factors are dimensionless. It cannot equal a time quantity dimensionally. A numeric result also requires the exact G input and unit system.
5. A simple pendulum's small-angle half-period is `pi * sqrt(L/g)`. At L = 1 m and standard gravity g = 9.80665 m/s², the half-period is 1.003204646... s, rounding to 1.003205 s. This verifies the arithmetic under those assumptions; local gravity, amplitude, and measurement uncertainty still matter.
6. Integers n with 2 <= n < 1000 and gcd(n, 6) = 1: 332.
7. Exactly 166 of those 332 integers are prime. The often-quoted 168 is pi(1000), the count of all primes <= 1000; it includes 2 and 3, which are not coprime to 6. All primes greater than 3 are in the coprime-to-6 set.

## Run

Requires Node.js with built-in test runner only:

```sh
node --test Research/GrantEnigmas/verifier.test.mjs
```

## Completion sequence

For each enigma, add a versioned claim record before implementing a test. Each record must contain:
- claim ID and verbatim claim;
- source/provenance and date;
- formal definitions and exact equation/construction;
- input data with units and uncertainty;
- null hypothesis or baseline and expected result;
- test method, tolerance, and independent reproduction instructions;
- result (+1/0/-1), test output, reviewer, and limitations.

Do not upgrade an UNKNOWN to PASS merely because a plausible interpretation can be found after seeing the data. Freeze the interpretation and acceptance criteria first.
