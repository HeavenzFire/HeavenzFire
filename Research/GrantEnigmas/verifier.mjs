/**
 * HeavenzFire Grant Enigmas verification primitives.
 * Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.
 * Node.js built-ins only. No network, telemetry, or third-party dependencies.
 */
export const TERNARY = Object.freeze({ PASS: 1, ABSTAIN: 0, FAIL: -1 });

export function gcd(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) {
    throw new TypeError("gcd requires safe integers");
  }
  a = Math.abs(a); b = Math.abs(b);
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

export function isPrime(n) {
  if (!Number.isSafeInteger(n) || n < 2) return false;
  if (n % 2 === 0) return n === 2;
  if (n % 3 === 0) return n === 3;
  for (let d = 5; d * d <= n; d += 6) {
    if (n % d === 0 || n % (d + 2) === 0) return false;
  }
  return true;
}

export function countCoprimeTo6Below(limitExclusive) {
  if (!Number.isSafeInteger(limitExclusive) || limitExclusive < 0) {
    throw new RangeError("limitExclusive must be a nonnegative safe integer");
  }
  let count = 0;
  for (let n = 2; n < limitExclusive; n++) if (gcd(n, 6) === 1) count++;
  return count;
}

export function countPrimesBelow(limitExclusive) {
  if (!Number.isSafeInteger(limitExclusive) || limitExclusive < 0) {
    throw new RangeError("limitExclusive must be a nonnegative safe integer");
  }
  let count = 0;
  for (let n = 2; n < limitExclusive; n++) if (isPrime(n)) count++;
  return count;
}

export function countPrimesCoprimeTo6Below(limitExclusive) {
  if (!Number.isSafeInteger(limitExclusive) || limitExclusive < 0) {
    throw new RangeError("limitExclusive must be a nonnegative safe integer");
  }
  let count = 0;
  for (let n = 2; n < limitExclusive; n++) {
    if (gcd(n, 6) === 1 && isPrime(n)) count++;
  }
  return count;
}

export function pendulumHalfPeriodSeconds(lengthMeters, gravityMetersPerSecondSquared) {
  if (!(Number.isFinite(lengthMeters) && lengthMeters > 0)) {
    throw new RangeError("lengthMeters must be finite and positive");
  }
  if (!(Number.isFinite(gravityMetersPerSecondSquared) && gravityMetersPerSecondSquared > 0)) {
    throw new RangeError("gravity must be finite and positive");
  }
  // Small-angle simple pendulum; half of the full period.
  return Math.PI * Math.sqrt(lengthMeters / gravityMetersPerSecondSquared);
}

export function dimensionalProduct(dimensions, factorDimensions = { M: 0, L: 0, T: 0 }) {
  const result = {};
  for (const key of new Set([...Object.keys(dimensions), ...Object.keys(factorDimensions)])) {
    result[key] = (dimensions[key] ?? 0) + (factorDimensions[key] ?? 0);
    if (result[key] === 0) delete result[key];
  }
  return result;
}

export function sameDimensions(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => (a[key] ?? 0) === (b[key] ?? 0));
}

export function auditKnownClaims() {
  const rotations = 7200 * 12;
  const cycles = 2592000 / 7200;
  const reverseBuilt = 86400 * (Math.sqrt(Math.PI) - 1);
  const coprimeCount = countCoprimeTo6Below(1000);
  const primesWithinCoprimeSet = countPrimesCoprimeTo6Below(1000);
  const allPrimesBelow1000 = countPrimesBelow(1000);
  const gDimensions = { M: -1, L: 3, T: -2 };
  const printedGExpressionDimensions = dimensionalProduct(gDimensions);

  return Object.freeze({
    rotations: { value: rotations, expected: 86400, ternary: rotations === 86400 ? 1 : -1 },
    cycles: { value: cycles, expected: 360, ternary: cycles === 360 ? 1 : -1 },
    reverseBuilt: {
      value: reverseBuilt,
      target: 86400,
      ternary: Math.abs(reverseBuilt - 86400) < 1e-9 ? 1 : -1
    },
    coprimeTo6: { value: coprimeCount, expected: 332, ternary: coprimeCount === 332 ? 1 : -1 },
    primesCoprimeTo6: {
      value: primesWithinCoprimeSet,
      expected: 166,
      ternary: primesWithinCoprimeSet === 166 ? 1 : -1
    },
    allPrimesBelow1000: {
      value: allPrimesBelow1000,
      expected: 168,
      ternary: allPrimesBelow1000 === 168 ? 1 : -1
    },
    printedGExpressionDimensions: {
      value: printedGExpressionDimensions,
      expectedTimeDimensions: { T: 1 },
      ternary: sameDimensions(printedGExpressionDimensions, { T: 1 }) ? 1 : -1
    }
  });
}

export const ENIGMA_STATUS = Object.freeze({
  alphaGeometry: 0,
  gtc: 0,
  quasiPrimeMusic: 0,
  waveMatrix: 0,
  pyramid432: 0,
  consciousness: 0
});

// Grant-Ghannam 24-wheel: a candidate filter, not a primality proof by itself.
export const PRIME_RESIDUES_MOD24 = Object.freeze([1, 5, 7, 11, 13, 17, 19, 23]);

export function passes24WheelCandidateFilter(n) {
  if (!Number.isSafeInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  return n % 24 === 1 || n % 24 === 5 || n % 24 === 7 || n % 24 === 11 ||
    n % 24 === 13 || n % 24 === 17 || n % 24 === 19 || n % 24 === 23;
}

export function isPrimeBy24WheelTrialDivision(n) {
  if (!Number.isSafeInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (!passes24WheelCandidateFilter(n)) return false;
  for (let d = 5; d * d <= n; d += 2) {
    if (n % d === 0) return false;
  }
  return true;
}

export function qGridProductsBelow(limitExclusive) {
  if (!Number.isSafeInteger(limitExclusive) || limitExclusive < 0) {
    throw new RangeError("limitExclusive must be a nonnegative safe integer");
  }
  const basis = [];
  for (let n = 5; n < limitExclusive; n++) {
    if (gcd(n, 6) !== 1) continue;
    // Prime or semiprime basis rows/columns, matching the paper's Q-grid description.
    let remaining = n;
    let factors = 0;
    for (let d = 5; d * d <= remaining && factors <= 2; d += 2) {
      while (remaining % d === 0) { remaining /= d; factors++; }
    }
    if (remaining > 1) factors++;
    if (factors === 1 || factors === 2) basis.push(n);
  }
  const products = new Set();
  for (const a of basis) {
    for (const b of basis) {
      const product = a * b;
      if (product >= limitExclusive) break;
      products.add(product);
    }
  }
  return products;
}

export function audit24Wheel(limitExclusive = 10000) {
  const qGrid = qGridProductsBelow(limitExclusive);
  const mismatches = [];
  for (let n = 2; n < limitExclusive; n++) {
    const referencePrime = isPrime(n);
    const wheelPrime = isPrimeBy24WheelTrialDivision(n);
    if (referencePrime !== wheelPrime) mismatches.push(n);
    const inPrimeResidue = passes24WheelCandidateFilter(n);
    if (n > 3 && referencePrime && !inPrimeResidue) mismatches.push(n);
    if (n > 3 && !referencePrime && inPrimeResidue && !qGrid.has(n)) mismatches.push(n);
  }
  return Object.freeze({
    limitExclusive,
    qGridCompositeCount: qGrid.size,
    mismatches,
    ternary: mismatches.length === 0 ? 1 : -1
  });
}
