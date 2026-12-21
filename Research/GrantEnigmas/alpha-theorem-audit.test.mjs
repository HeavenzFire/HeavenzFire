import test from "node:test";
import assert from "node:assert/strict";
import { evaluateGrantAlphaEquation } from "./alpha-theorem-audit.mjs";

const r = evaluateGrantAlphaEquation();

test("T1 reproduces the printed harmonic-collapse term", () => {
  assert.ok(Math.abs(r.t1 - 1.3702936918017719) < 2e-15);
});

test("T2 reproduces 1/(42*360)", () => {
  assert.ok(Math.abs(r.t2 - 0.00006613756613756614) < 1e-18);
});

test("symbolic T3 differs from the paper's printed decimal evaluation", () => {
  assert.ok(Math.abs(r.t3 - 1.0061803398874988e-7) < 1e-21);
  assert.ok(Math.abs(r.t3NumericallyReported - 1.000006180339887e-7) < 1e-22);
  assert.ok(Math.abs(r.t3NumericEvaluationError + 6.174e-10) < 1e-12);
});

test("printed T1+T2+T3 does not equal the paper's reported geometric sum", () => {
  assert.ok(Math.abs(r.geometricSum - 1.3703599299859435) < 2e-15);
  assert.ok(Math.abs(r.paperReportedGeometricExcess - 6.18030565e-8) < 2e-13);
  assert.ok(r.reportedGeometricExcessToT3CorrectionRatio > 99.9);
  assert.ok(r.reportedGeometricExcessToT3CorrectionRatio < 100.1);
});

test("printed equation projected by 100 gives about 137.035992998594, not 137.0359991789", () => {
  assert.ok(Math.abs(r.printedEquationPhysical - 137.03599299859435) < 2e-12);
  assert.ok(Math.abs(r.equationToClaimedValue - 0.00000618030565) < 2e-11);
});

test("printed equation misses CODATA by about 294 standard uncertainties", () => {
  assert.ok(r.equationResidualSigma < -294 && r.equationResidualSigma > -295);
});

test("paper's final claimed value is within CODATA uncertainty but is not produced by its equation", () => {
  assert.ok(Math.abs(r.claimedValueResidualFromCodata) < r.codataStandardUncertainty);
  assert.ok(Math.abs(r.equationToClaimedValue) > 1e-6);
});

test("paper's CODATA difference is 1.9e-9, not the stated 1.9e-12", () => {
  assert.ok(Math.abs(r.actualClaimedCodataDelta - 1.9e-9) < 1e-14);
  assert.ok(r.claimedCodataDeltaScaleError > 999);
  assert.ok(r.claimedCodataDeltaScaleError < 1001);
});

test("paper's residual corresponds to phi^-1 times 1e-5, not 1e-6", () => {
  assert.ok(Math.abs(r.paperClaimedDelta - r.phiTimes1eMinus5) < 3e-12);
  assert.ok(r.claimedDeltaScaleError > 9.99);
  assert.ok(r.claimedDeltaScaleError < 10.01);
});

test("numeric agreement alone does not upgrade the physical derivation from unknown", () => {
  assert.equal(r.physicalDerivationStatus, 0);
});
