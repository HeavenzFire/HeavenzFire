'use strict';

// Advisory qutrit math only. The classical ternary policy remains authoritative.
// Decision encoding: DENY=-1, ABSTAIN=0, ALLOW=+1.
const LABELS = Object.freeze(['DENY', 'ABSTAIN', 'ALLOW']);
const EPSILON = 1e-10;

function finiteNonNegative(value, name) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(name + ' must be finite and non-negative');
}

function bornProbabilities(amplitudes) {
  if (!Array.isArray(amplitudes) || amplitudes.length !== 3) {
    throw new TypeError('amplitudes must contain exactly three {re, im} values');
  }
  const weights = amplitudes.map((a, i) => {
    if (!a || !Number.isFinite(a.re) || !Number.isFinite(a.im)) {
      throw new TypeError('amplitude ' + i + ' must have finite re and im');
    }
    return a.re * a.re + a.im * a.im;
  });
  const norm = weights.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(norm) || norm <= EPSILON) throw new RangeError('amplitude norm must be positive and finite');
  const probabilities = weights.map(value => value / norm);
  return Object.freeze({
    labels: LABELS,
    probabilities: Object.freeze(probabilities),
    normalization: norm
  });
}

function validateDensityMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length !== 3
      || matrix.some(row => !Array.isArray(row) || row.length !== 3)) {
    throw new TypeError('density matrix must be 3x3');
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (!Number.isFinite(matrix[i][j])) throw new TypeError('density matrix entries must be finite');
      if (Math.abs(matrix[i][j] - matrix[j][i]) > 1e-8) {
        throw new RangeError('real density matrix must be symmetric');
      }
    }
  }
  const trace = matrix[0][0] + matrix[1][1] + matrix[2][2];
  if (Math.abs(trace - 1) > 1e-8) throw new RangeError('density matrix trace must equal one');
  const eigenvalues = symmetricEigenvalues(matrix);
  if (Math.min(...eigenvalues) < -1e-8) throw new RangeError('density matrix must be positive semidefinite');
  return eigenvalues;
}

// Jacobi diagonalization for a real symmetric 3x3 matrix.
function symmetricEigenvalues(input) {
  const a = input.map(row => row.slice());
  for (let iteration = 0; iteration < 32; iteration++) {
    let p = 0, q = 1, largest = Math.abs(a[0][1]);
    for (const [i, j] of [[0, 2], [1, 2]]) {
      if (Math.abs(a[i][j]) > largest) {
        largest = Math.abs(a[i][j]); p = i; q = j;
      }
    }
    if (largest < 1e-14) break;
    const angle = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(angle), s = Math.sin(angle);
    const app = c*c*a[p][p] - 2*s*c*a[p][q] + s*s*a[q][q];
    const aqq = s*s*a[p][p] + 2*s*c*a[p][q] + c*c*a[q][q];
    for (let k = 0; k < 3; k++) {
      if (k !== p && k !== q) {
        const akp = c*a[k][p] - s*a[k][q];
        const akq = s*a[k][p] + c*a[k][q];
        a[k][p] = a[p][k] = akp;
        a[k][q] = a[q][k] = akq;
      }
    }
    a[p][p] = app; a[q][q] = aqq; a[p][q] = a[q][p] = 0;
  }
  return [a[0][0], a[1][1], a[2][2]].sort((x, y) => x - y);
}

function dephaseQutrit(matrix, gamma, deltaT) {
  finiteNonNegative(gamma, 'gamma');
  finiteNonNegative(deltaT, 'deltaT');
  validateDensityMatrix(matrix);
  const factor = Math.exp(-gamma * deltaT);
  const output = matrix.map((row, i) => row.map((value, j) => i === j ? value : value * factor));
  validateDensityMatrix(output);
  return output;
}

function vonNeumannEntropy(matrix) {
  const eigenvalues = validateDensityMatrix(matrix);
  return -eigenvalues.reduce((sum, raw) => {
    const p = Math.max(0, raw);
    return p <= EPSILON ? sum : sum + p * Math.log2(p);
  }, 0);
}

// Pure-dephasing channel: rho_ij(t)=exp(-gamma*dt)rho_ij(0), i!=j.
// This is a real-symmetric qutrit density-matrix subset, not a full complex
// Lindblad solver. Entropy screening is an engineering policy, not a theorem.
function entropyScreen(classicalDecision, entropy, threshold) {
  if (![-1, 0, 1].includes(classicalDecision)) throw new RangeError('invalid ternary decision');
  if (!Number.isFinite(entropy) || entropy < 0) throw new RangeError('entropy must be finite and non-negative');
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > Math.log2(3)) {
    throw new RangeError('threshold must be within [0, log2(3)]');
  }
  if (classicalDecision !== 1) {
    return Object.freeze({ decision: classicalDecision, downgraded: false, reason: 'classical_non_allow_preserved' });
  }
  if (entropy >= threshold) {
    return Object.freeze({ decision: 0, downgraded: true, reason: 'entropy_threshold_abstain' });
  }
  return Object.freeze({ decision: 1, downgraded: false, reason: 'entropy_below_threshold' });
}

module.exports = { LABELS, bornProbabilities, dephaseQutrit, vonNeumannEntropy, entropyScreen };
