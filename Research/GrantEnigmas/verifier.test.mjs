import test from "node:test";
import assert from "node:assert/strict";
import {
  TERNARY, gcd, isPrime, countCoprimeTo6Below, countPrimesBelow,
  countPrimesCoprimeTo6Below, pendulumHalfPeriodSeconds,
  sameDimensions, auditKnownClaims, ENIGMA_STATUS
} from "./verifier.mjs";

test("ternary contract is explicit", () => {
  assert.deepEqual(TERNARY, { PASS: 1, ABSTAIN: 0, FAIL: -1 });
});

test("rotation arithmetic is exact", () => {
  assert.equal(7200 * 12, 86400);
});

test("cycle arithmetic is exact", () => {
  assert.equal(2592000 / 7200, 360);
});

test("reverse-built pi expression is not 86400", () => {
  const value = 86400 * (Math.sqrt(Math.PI) - 1);
  assert.ok(Math.abs(value - 66740.0127) < 0.001);
  assert.notEqual(value, 86400);
});

test("coprime-to-six count excludes 1 and is 332 below 1000", () => {
  assert.equal(countCoprimeTo6Below(1000), 332);
  assert.equal(gcd(1, 6), 1);
});

test("168 counts all primes below 1000, not primes coprime to six", () => {
  assert.equal(countPrimesBelow(1000), 168);
  assert.equal(countPrimesCoprimeTo6Below(1000), 166);
  assert.equal(isPrime(2), true);
  assert.equal(isPrime(3), true);
  assert.equal(gcd(2, 6), 2);
  assert.equal(gcd(3, 6), 3);
  assert.equal(isPrime(997), true);
});

test("simple pendulum half-period follows the stated small-angle formula", () => {
  const seconds = pendulumHalfPeriodSeconds(1, 9.80665);
  assert.ok(Math.abs(seconds - Math.PI * Math.sqrt(1 / 9.80665)) < 1e-12);
  assert.ok(seconds > 1 && seconds < 1.01);\n  assert.ok(Math.abs(seconds - 1.003205) < 0.000001);
  assert.throws(() => pendulumHalfPeriodSeconds(0, 9.80665), RangeError);
});

test("dimensionless factors cannot change dimensions of G into time", () => {
  const gDimensions = { M: -1, L: 3, T: -2 };
  assert.equal(sameDimensions(gDimensions, { T: 1 }), false);
});

test("audit ledger separates prime-count interpretations", () => {
  const result = auditKnownClaims();
  assert.equal(result.primesCoprimeTo6.value, 166);
  assert.equal(result.allPrimesBelow1000.value, 168);
  assert.equal(result.printedGExpressionDimensions.ternary, -1);
});

test("all six open enigmas remain abstentions pending formal definitions", () => {
  assert.deepEqual(ENIGMA_STATUS, {
    alphaGeometry: 0, gtc: 0, quasiPrimeMusic: 0,
    waveMatrix: 0, pyramid432: 0, consciousness: 0
  });
});


test("24-wheel residues contain every prime greater than three", async () => {
  const { passes24WheelCandidateFilter, PRIME_RESIDUES_MOD24 } = await import("./verifier.mjs");
  assert.deepEqual(PRIME_RESIDUES_MOD24, [1, 5, 7, 11, 13, 17, 19, 23]);
  for (let n = 5; n < 10000; n++) if (isPrime(n)) assert.equal(passes24WheelCandidateFilter(n), true, String(n));
});

test("24-wheel filter is only a candidate filter; composites can pass", async () => {
  const { passes24WheelCandidateFilter, isPrimeBy24WheelTrialDivision } = await import("./verifier.mjs");
  assert.equal(passes24WheelCandidateFilter(25), true);
  assert.equal(isPrimeBy24WheelTrialDivision(25), false);
  assert.equal(isPrimeBy24WheelTrialDivision(9973), true);
});

test("literal prime/semiprime-axis Q-grid has finite-range counterexamples", async () => {
  const { audit24Wheel } = await import("./verifier.mjs");
  const result = audit24Wheel(10000);
  assert.equal(result.ternary, -1);
  for (const counterexample of [3125, 4375, 6125, 6875, 8125, 8575, 9625]) {
    assert.ok(result.mismatches.includes(counterexample), String(counterexample));
  }
});


test("every prime greater than three has square congruent to one modulo 24", () => {
  for (let p = 5; p < 10000; p++) {
    if (isPrime(p)) assert.equal((p * p) % 24, 1, String(p));
  }
});
