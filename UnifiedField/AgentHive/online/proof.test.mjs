import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("./proof.html", import.meta.url), "utf8");
const VERIFIED = Object.freeze({
  swarm16: "12/12",
  freshMain: "28/28",
  ethernet: "8/8",
  main: "599e8db4"
});

test("page contains exactly the approved numeric evidence values", () => {
  const visible = page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ");
  const values = [...visible.matchAll(/(?<![A-Za-z])[-+]?\d+(?:\.\d+)?(?![A-Za-z])/g)].map(m => m[0]);
  const allowed = new Set(["16", "12", "28", "8", "+1", "0", "-1"]);
  assert.deepEqual([...new Set(values)].sort(), [...allowed].sort());
  for (const evidence of Object.values(VERIFIED)) assert.ok(visible.includes(evidence), "missing verified evidence: " + evidence);
});

test("page contains no external URLs or endpoint references", () => {
  assert.doesNotMatch(page, /https?:\\/\\//i);
  assert.doesNotMatch(page, /\\bwww\\./i);
  assert.doesNotMatch(page, /(?:src|href)\\s*=\\s*["']\\/\\//i);
});

test("page contains no telemetry, analytics, tracking, or beacon code", () => {
  assert.doesNotMatch(page, /sendBeacon|google-analytics|gtag\\s*\\(|analytics|telemetry|tracking\\s+pixel/i);
});

test("all required honest abstains remain visible", () => {
  for (const phrase of [
    "not sixteen live LLMs",
    "local core is not connected",
    "TUF audit has not yet been run",
    "GitHub Pages is not enabled"
  ]) assert.ok(page.toLowerCase().includes(phrase.toLowerCase()), "missing honest abstain: " + phrase);
});

test("the three-way truth gate is explicit", () => {
  for (const token of ["+1", "0", "-1", "ALLOW", "ABSTAIN", "DENY"]) assert.ok(page.includes(token));
});

test("life-first purpose is described without claiming achieved impact", () => {
  assert.match(page, /protect children and families/i);
  assert.match(page, /bring soldiers home safely/i);
  assert.match(page, /not outcomes claimed as already achieved/i);
  assert.match(page, /No client deployment, revenue, lives saved, or families served is claimed/i);
});
