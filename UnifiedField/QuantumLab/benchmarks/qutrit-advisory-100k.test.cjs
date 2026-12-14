'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bornProbabilities, dephaseQutrit, vonNeumannEntropy, entropyScreen } = require('../../FieldCore/qutrit-advisory-layer.cjs');

function pureDensity(v) {
  return v.map(x => v.map(y => x * y));
}

test('Born probabilities normalize complex qutrit amplitudes and preserve label order', () => {
  const result = bornProbabilities([{re:1,im:0},{re:0,im:1},{re:0,im:0}]);
  assert.deepEqual(result.labels, ['DENY','ABSTAIN','ALLOW']);
  assert.deepEqual(result.probabilities, [0.5,0.5,0]);
  assert.equal(result.probabilities.reduce((a,b)=>a+b,0), 1);
});

test('Born probabilities reject zero norm and malformed amplitudes', () => {
  assert.throws(() => bornProbabilities([{re:0,im:0},{re:0,im:0},{re:0,im:0}]), /norm/);
  assert.throws(() => bornProbabilities([1,2,3]), /finite re and im/);
});

test('pure dephasing preserves trace, positivity, and deterministic entropy', () => {
  const s = [Math.sqrt(0.8), Math.sqrt(0.1), Math.sqrt(0.1)];
  const rho = pureDensity(s);
  const before = vonNeumannEntropy(rho);
  const evolved = dephaseQutrit(rho, 0.8, 1.25);
  const after = vonNeumannEntropy(evolved);
  const trace = evolved[0][0] + evolved[1][1] + evolved[2][2];
  assert.ok(Math.abs(trace - 1) < 1e-12);
  assert.ok(after > before);
  assert.equal(after, vonNeumannEntropy(dephaseQutrit(rho, 0.8, 1.25)));
});

test('dephasing identity at zero rate and rejects non-physical matrices', () => {
  const rho = pureDensity([1,0,0]);
  assert.deepEqual(dephaseQutrit(rho, 0, 100), rho);
  assert.throws(() => vonNeumannEntropy([[1.2,0,0],[0,-0.1,0],[0,0,-0.1]]), /positive semidefinite/);
});

test('entropy screen may only downgrade ALLOW; DENY and ABSTAIN are invariant', () => {
  assert.deepEqual(entropyScreen(1, 0.8, 0.5), {decision:0,downgraded:true,reason:'entropy_threshold_abstain'});
  assert.equal(entropyScreen(-1, 0.8, 0.5).decision, -1);
  assert.equal(entropyScreen(0, 0.8, 0.5).decision, 0);
  assert.equal(entropyScreen(1, 0.1, 0.5).decision, 1);
});
