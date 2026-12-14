import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAffect } from "../src/affective-engine.mjs";

test("neutral defaults are deterministic and explicitly modeled", () => {
  const a = evaluateAffect({ id: "e0" });
  const b = evaluateAffect({ id: "e0" });
  assert.deepEqual(a, b);
  assert.equal(a.affect.label, "neutral");
  assert.equal(a.affect.epistemicStatus, "modeled-affect-not-felt-experience");
  assert.equal(a.affect.consciousnessClaim, false);
});

test("positive goal congruence raises valence", () => {
  const low = evaluateAffect({ intensity: 0.2 }, { appraisal: { goalCongruence: -0.8 } });
  const high = evaluateAffect({ intensity: 0.2 }, { appraisal: { goalCongruence: 0.8 } });
  assert.ok(high.affect.valence > low.affect.valence);
});

test("all normalized outputs remain in bounds", () => {
  const out = evaluateAffect(
    { intensity: 9 },
    { appraisal: { novelty: 8, goalCongruence: -8, controllability: -3, certainty: 5, socialRelevance: 2, importance: 7 } }
  );
  assert.ok(out.affect.valence >= -1 && out.affect.valence <= 1);
  assert.ok(out.affect.arousal >= 0 && out.affect.arousal <= 1);
  assert.ok(out.affect.confidence >= 0 && out.affect.confidence <= 1);
  for (const key of ["stressLoad", "recoveryDrive", "activationDrive"]) {
    assert.ok(out.endocrine[key] >= 0 && out.endocrine[key] <= 1);
  }
});

test("invalid numeric inputs fail closed", () => {
  assert.throws(() => evaluateAffect({ intensity: NaN }), /finite number/);
  assert.throws(() => evaluateAffect({ intensity: "high" }), /finite number/);
});

test("expression is suppressed without explicit per-modality consent", () => {
  const out = evaluateAffect({ intensity: 0.9 }, { consent: {} });
  assert.equal(out.expression.face, null);
  assert.equal(out.expression.voice, null);
  assert.equal(out.expression.body, null);
  assert.deepEqual(out.expression.suppressed, ["face", "voice", "body"]);
});

test("only explicitly consented expression channels receive proposals", () => {
  const out = evaluateAffect({ intensity: 0.8 }, { consent: { face: true } });
  assert.ok(out.expression.face);
  assert.equal(out.expression.voice, null);
  assert.equal(out.expression.body, null);
});

test("memory remains ephemeral even when caller opts in", () => {
  const out = evaluateAffect({ id: "private-event", intensity: 0.8 }, {
    appraisal: { novelty: 1, importance: 1 },
    memoryOptIn: true
  });
  assert.equal(out.memory.callerOptIn, true);
  assert.equal(out.memory.persistence, "not-stored");
  assert.equal(out.memory.requiresExplicitOptIn, true);
  assert.equal(out.memory.eventId, "private-event");
});

test("endocrine outputs are clearly abstract signals, not hormone measurements", () => {
  const out = evaluateAffect({ intensity: 1 });
  assert.equal(out.endocrine.semantics, "abstract-control-signals-not-hormone-levels");
});
