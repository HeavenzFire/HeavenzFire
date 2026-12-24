import { readFile } from "node:fs/promises";

const page = await readFile(new URL("./proof.html", import.meta.url), "utf8");
const errors = [];
const expected = ["12/12", "28/28", "8/8", "87dce76796f0d0e13b487b8c0758ab44a0bf98b3"];
const historicalRecord = "12/12, 28/28, and 8/8 counts are prior reported results, not reruns against this refreshed baseline";
const honest = [
  "not sixteen live LLMs",
  "local core is not connected",
  "TUF audit has not yet been run",
  "GitHub Pages is not enabled"
];

for (const value of expected) {
  if (!page.includes(value)) errors.push("missing verified evidence: " + value);
}
if (!page.toLowerCase().includes(historicalRecord.toLowerCase())) {
  errors.push("historical test counts are not labelled as prior reported results");
}

const visible = page
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/&[a-z]+;/gi, " ");
const numericText = visible.replace(/\b[0-9a-f]{8,40}\b/gi, " ");
const numericValues = [...numericText.matchAll(/(?<![A-Za-z0-9])[-+]?\d+(?:\.\d+)?(?![A-Za-z0-9])/g)].map(match => match[0]);
const allowed = new Set(["16", "12", "28", "8", "+1", "0", "-1"]);
for (const value of new Set(numericValues)) {
  if (!allowed.has(value)) errors.push("unapproved numeric claim: " + value);
}
for (const value of allowed) {
  if (!numericValues.includes(value)) errors.push("missing expected gate or role number: " + value);
}

if (page.includes("https:" + "//") || page.includes("http:" + "//") || page.toLowerCase().includes("www.")) {
  errors.push("external URL or endpoint reference detected");
}
for (const token of ["sendBeacon", "google-analytics", "gtag(", "analytics", "telemetry", "tracking pixel"]) {
  if (page.toLowerCase().includes(token.toLowerCase())) errors.push("telemetry marker detected: " + token);
}
for (const phrase of honest) {
  if (!page.toLowerCase().includes(phrase.toLowerCase())) errors.push("missing honest abstain: " + phrase);
}
const sections = [...page.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)].map(match => match[1]);
if (sections.length < 6 || sections.some(section => !/class="tag (?:measured|claimed|abstain)"/i.test(section))) {
  errors.push("one or more content sections lack an evidence classification");
}
if (!/<html lang="en">/i.test(page) || !/name="viewport"/i.test(page) || !/href="#main"/i.test(page) || !/:focus-visible/i.test(page)) {
  errors.push("baseline accessibility marker missing");
}

if (errors.length) {
  for (const error of errors) process.stderr.write("FAIL: " + error + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("PASS: proof page evidence, numeric bounds, honest abstains, classifications, accessibility markers, and no-external/no-telemetry checks\n");
}
