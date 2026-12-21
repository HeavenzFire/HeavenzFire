# HeavenzFire Independent Research Note 001

## A finite-range stress test of the literal 24-wheel Q-grid

**Prepared by:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Repository:** HeavenzFire/HeavenzFire  
**Status:** Research note; not submitted, sent, or publicly posted  
**Primary source:** Robert E. Grant and Talal Ghannam, "Accurate and Infinite Prime Prediction from Novel Quasi-Prime Analytical Methodology," arXiv:1903.08570 (2019), https://arxiv.org/abs/1903.08570

### Purpose

This note tests one narrowly stated part of the published 24-wheel method. It is not a judgment on the authors or on their broader research program.

### Published construction under test

The paper identifies the prime residue classes modulo 24 as:

`1, 5, 7, 11, 13, 17, 19, 23`

with 2 and 3 treated as exceptional primes. It describes a Q-grid whose axes consist of primes and semiprimes and whose products populate composite entries in the prime moduli.

The paper further states that a number in the prime moduli that is absent from the Q-grid is prime.

### Independent finite-range result

The verifier generated the literal prime/semiprime basis below 10,000, formed all pairwise products below 10,000, and compared the resulting Q-grid membership with an independent primality baseline.

Seven composite counterexamples below 10,000 occupy the listed prime residue classes but are not products of two prime-or-semiprime basis entries:

| n | Factorization | n mod 24 | Total prime factors, multiplicity |
|---:|---|---:|---:|
| 3,125 | 5^5 | 5 | 5 |
| 4,375 | 5^4 × 7 | 7 | 5 |
| 6,125 | 5^3 × 7^2 | 5 | 5 |
| 6,875 | 5^4 × 11 | 11 | 5 |
| 8,125 | 5^4 × 13 | 13 | 5 |
| 8,575 | 5^2 × 7^3 | 7 | 5 |
| 9,625 | 5^3 × 7 × 11 | 1 | 5 |

All seven are composite, coprime to 6, and in the paper's stated prime residue classes modulo 24. Each has five prime factors counted with multiplicity. A product of two axis entries, each restricted to a prime or semiprime, can contain at most four prime factors counted with multiplicity. Therefore these entries cannot appear in that literal two-axis product grid.

### Verdict

**-1 for the literal claim that every composite number in the prime moduli is represented by a single product of two prime-or-semiprime axis entries.**

This is a scoped finite counterexample to the stated grid construction, not a disproof of every possible recursive, expanded, or differently indexed Q-grid interpretation. If the intended grid permits additional composite axis entries or recursive products, that definition should be made explicit and tested as a separate algorithm.

### What remains valid

- Every prime greater than 3 lies in one of the eight unit residue classes modulo 24.
- The residue filter is necessary but not sufficient for primality. For example, 25 ≡ 1 (mod 24), yet 25 is composite.
- For every prime p > 3, p² ≡ 1 (mod 24). This follows from the unit residues and is independently checked by the verifier.
- A finite-range test cannot establish an infinite theorem or a performance advantage.

### Reproduction

From the repository root:

```sh
node --test Research/GrantEnigmas/verifier.test.mjs
```

The 24-wheel audit is implemented in `Research/GrantEnigmas/verifier.mjs`; regression coverage is in `Research/GrantEnigmas/verifier.test.mjs`.

### Questions for a future technical discussion

1. Is the Q-grid strictly a single multiplication of prime/semiprime row and column entries, or are recursive products intended?
2. If recursive products are intended, what is the exact stopping rule and indexing algorithm?
3. Can the authors provide a formal completeness argument for all composite numbers in the prime residue classes?
4. What benchmark dataset and independently reproducible timing protocol should be used to compare the proposed method with established primality and factorization algorithms?

The aim is constructive: preserve the valid modular structure, identify the exact scope of the Q-grid, and make the strongest version of the method independently reproducible.
