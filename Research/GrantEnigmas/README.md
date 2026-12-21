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
7. Exactly 166 of those 332 integers are prime. The count of all primes below 1,000 is 168; it includes 2 and 3. The 166 primes greater than 3 are in the coprime-to-6 set. This elementary count is not the Grant-Ghannam quasi-prime/Q-grid algorithm.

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


## Primary-source audit: Grant & Ghannam 24-wheel

Primary source: Robert E. Grant and Talal Ghannam, "Accurate and Infinite Prime Prediction from Novel Quasi-Prime Analytical Methodology" (arXiv:1903.08570, submitted 20 March 2019): https://arxiv.org/abs/1903.08570

The paper defines the 24-wheel prime residue classes as 1, 5, 7, 11, 13, 17, 19, and 23 modulo 24, excluding exceptional primes 2 and 3. It describes a Q-grid whose axes comprise primes and semiprimes and whose products populate the composite positions in those prime moduli. It calls non-prime numbers on those moduli quasi-primes when their factors exclude 2 and 3.

Independent mathematical status:
- Every prime p > 3 is coprime to 6, and its residue modulo 24 is one of the eight listed residues. This is a necessary candidate filter, not sufficient for primality.
- Example: 25 ≡ 1 (mod 24), but 25 is composite. Therefore residue membership alone cannot prove primality.
- The Q-grid is described as a multiplication construction with prime and semiprime axes. This implementation materializes those literal basis products and cross-checks them against a separate trial-division reference.
- The literal two-axis construction misses composites with more than four prime factors counted with multiplicity. For example, 3125 = 5^5 is a composite in a prime residue class modulo 24, but cannot be represented as a product of two prime-or-semiprime axis entries. Other counterexamples below 10,000 include 4375, 6125, 6875, 8125, 8575, and 9625.
- Under the literal finite Q-grid definition, the claim that every composite in the prime moduli appears as a grid product fails. This does not rule out a different recursive or expanded interpretation; such an interpretation must be explicitly specified and tested.
- Finite tests do not prove or disprove the paper's separate infinite claims, nor benchmark its optimized indexing method. No speed superiority or no-division property is claimed by this verifier.
- The paper's Appendix A claim p² ≡ 1 (mod 24) for every prime p > 3 follows from the eight unit residues modulo 24; test this as an identity separately.

The finite audit is a reproducibility check of the described classification, not a validation of every theorem or application in the paper.


## Fine-structure constant audit

The December 2025 Grant alpha equation has been transcribed and tested independently. The printed three-term equation does not reproduce the paper's reported sum or final value; its literal projected result is approximately 137.035992998594. The claimed final value is within CODATA 2022 uncertainty, but that does not repair the equation's internal arithmetic discrepancies or establish a physical derivation. See [RESEARCH-NOTE-002-ALPHA-AUDIT.md](./RESEARCH-NOTE-002-ALPHA-AUDIT.md) and the standalone Node.js verifier/tests. The physical origin of alpha remains 0 UNKNOWN.
