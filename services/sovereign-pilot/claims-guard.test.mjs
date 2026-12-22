import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkClaims } from "./claims-guard.mjs";

const root = new URL("./", import.meta.url);
const [playbook, checklist] = await Promise.all([
  readFile(new URL("DEMO-PLAYBOOK.md", root), "utf8"),
  readFile(new URL("ASSESSMENT-CHECKLIST.md", root), "utf8")
]);
const clean = { playbook, checklist };

test("both authored documents pass the claims guard", () => {
  assert.deepEqual(checkClaims(clean), { valid: true, errors: [] });
});

const forbiddenCases = [
  ["guaranteed outcome", "Guaranteed savings of $10,000."],
  ["lives saved", "We have saved 2 lives."],
  ["families served", "We have served 3 families."],
  ["positive client count", "We have 1 paying client."],
  ["positive revenue", "Revenue to date: $1."],
  ["testimonial claim", "Customer testimonial: this changed everything."],
  ["HIPAA status", "Our service is HIPAA-compliant and certified."],
  ["absolute security", "This system is 100% secure."]
];

for (const [label, phrase] of forbiddenCases) {
  test("rejects " + label, () => {
    const result = checkClaims({ playbook: clean.playbook + "\n" + phrase, checklist: clean.checklist });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some(error => error.document === "playbook"));
  });
}

const requiredCases = [
  ["assessment credit", "$250 credited toward pilot"],
  ["assessment data boundary", "No client data during assessment"],
  ["zero baseline", "zero clients and zero revenue to date"],
  ["human approval", "human approves anything that sends or changes a record"]
];

for (const [label, required] of requiredCases) {
  test("rejects a missing " + label + " line", () => {
    const altered = clean.checklist.replace(required, "[omitted]");
    const result = checkClaims({ playbook: clean.playbook, checklist: altered });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some(error =>
      error.document === "checklist" && error.code === "REQUIRED_HONEST_LINE_MISSING"
    ));
  });
}

test("rejects missing document input", () => {
  const result = checkClaims({ playbook, checklist: null });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.document === "checklist" && error.code === "DOCUMENT_MISSING"));
});
