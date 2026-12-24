import { readFile } from "node:fs/promises";

const page = await readFile(new URL("./proof.html", import.meta.url), "utf8");
const index = await readFile(new URL("./index.html", import.meta.url), "utf8");
const topology = await readFile(new URL("./swarm16.mjs", import.meta.url), "utf8");
const errors = [];
const expected = ["12/12", "28/28", "8/8", "f9e9005886bfe5faf05d042c0922d7c735cc60da", "deployed December 23, 2026"];
const historicalRecord = "12/12, 28/28, and 8/8 counts are prior reported results, not reruns against this baseline";
const honest = [
  "not sixteen live LLMs",
  "local core is not connected",
  "TUF audit has not yet been run",
  "GitHub Pages is live via GitHub Actions"
];

for (const value of expected) {
  if (!page.includes(value)) errors.push("missing verified evidence: " + value);
}
if (!page.toLowerCase().includes(historicalRecord.toLowerCase())) {
  errors.push("historical test counts are not labelled as prior reported results");
}

const visible = page
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/&[a-z]+;/gi, " ");
const numericText = visible.replace(/\b[0-9a-f]{8,40}\b/gi, " ").replace(/\bnine-0[1-9]\b/g, " ");
const numericValues = [...numericText.matchAll(/(?<![A-Za-z0-9])[-+]?\d+(?:\.\d+)?(?![A-Za-z0-9])/g)].map(match => match[0]);
const allowed = new Set(["16", "12", "28", "8", "2026", "23", "+1", "0", "-1"]);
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
if (/GitHub Pages is not enabled|This page does not enable hosting|MEASURED · BRANCH CONTENT/i.test(page)) {
  errors.push("stale Pages hosting claim detected");
}
if (!page.includes("f9e9005886bfe5faf05d042c0922d7c735cc60da") || !/deployed December 23, 2026/i.test(page)) {
  errors.push("live deployment date or main baseline missing");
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
for (const source of [page, index]) {
  if (!/prefers-reduced-motion:reduce/i.test(source) || !/prefers-reduced-motion:no-preference/i.test(source)) errors.push("reduced-motion support missing");
  if (/https?:\/\//i.test(source) || /www\./i.test(source)) errors.push("external URL found in experience surface");
  if (/GitHub Pages is not enabled|This page does not enable hosting|MEASURED · BRANCH CONTENT/i.test(source)) errors.push("stale hosting claim found");
}
for (let n = 1; n <= 9; n++) if (!page.includes("nine-0" + n)) errors.push("missing Nine topology slot: nine-0" + n);
for (const stage of ["Dreamer", "Realist", "Critic"]) if (!page.includes(stage)) errors.push("missing experience stage: " + stage);
if (!topology.includes("EXPERIENCE_TOPOLOGY") || !topology.includes("identity:null")) errors.push("identity-neutral topology definition missing");
if (!page.includes("Walt Disney emulation") || !/not the historical person, an endorsement, or a live agent/i.test(page)) errors.push("experience emulation boundary missing");


const chamberMarkers = [
  "OASIS · The Chamber of Reassembly",
  "darkness-to-light",
  "digital-pyramids-reflecting-each-other",
  "entangled-reassembly",
  "heart-weighed-against-feather",
  "CONTEMPORARY MOTIF APPROXIMATION",
  "HISTORICAL EXACTNESS UNVERIFIED",
  "LIVE OASIS GENERATION NOT CONNECTED",
  "fake-provider-only"
];
for (const marker of chamberMarkers) if (!(page + index + topology).includes(marker)) errors.push("missing OASIS chamber contract: " + marker);
if (!/aria-labelledby="oasis-title"/i.test(page) || !/aria-label="Two stylized digital pyramid mirrors/i.test(page) || !/<title id="threads-title">Entangled threads of reassembly<\/title>/i.test(page)) errors.push("OASIS chamber accessibility labels missing");
if (!/OASIS_CHAMBER_EXPERIENCE/.test(topology) || !/glyphExactness:"unverified"/.test(topology) || !/liveOasisGeneration:false/.test(topology)) errors.push("OASIS chamber symbolic/abstain metadata missing");
if (page.includes("https://") || page.includes("http://") || page.toLowerCase().includes("www.") || ["sendBeacon","google-analytics","gtag(","analytics.js","tracking pixel"].some(token=>page.toLowerCase().includes(token.toLowerCase()))) errors.push("external or telemetry marker found in OASIS chamber");
if (errors.length) {
  for (const error of errors) process.stderr.write("FAIL: " + error + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("PASS: proof page evidence, numeric bounds, honest abstains, classifications, accessibility markers, and no-external/no-telemetry checks\n");
}
