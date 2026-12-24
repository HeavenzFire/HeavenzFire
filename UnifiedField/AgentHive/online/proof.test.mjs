import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const here = new URL("./", import.meta.url);
const page = await readFile(new URL("proof.html", here), "utf8");
const index = await readFile(new URL("index.html", here), "utf8");
const readme = await readFile(new URL("README.md", here), "utf8");
const verifier = await readFile(new URL("proof-verify.mjs", here), "utf8");
const nextSlices = await readFile(new URL("NEXT-SLICES.md", here), "utf8");
const experienceModule = await readFile(new URL("swarm16.mjs", here), "utf8");
const VERIFIED = Object.freeze({
  swarm16: "12/12",
  freshMain: "28/28",
  ethernet: "8/8",
  priorDeployedMain: "f9e9005886bfe5faf05d042c0922d7c735cc60da",
  currentMain: "b20f497f91f979b9233ccd9685a1a6074eee2e91",
  branchAcceptanceRun: "51532019170",
  testedBranchHead: "77142f1bc1397961fb9d5347dddce0ffeecb86d7"
});

test("page contains only approved quantitative evidence and the exact verified record", () => {
  const visible = page.replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ");
  const numericText = visible.replace(/\b[0-9a-f]{8,40}\b/gi, " ").replace(/\bnine-0[1-9]\b/g, " ").replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, " ");
  const values = [...numericText.matchAll(/(?<![A-Za-z0-9])[-+]?\d+(?:\.\d+)?(?![A-Za-z0-9])/g)].map(m => m[0]);
  const allowed = new Set(["16", "12", "28", "8", "2026", "23", "256", "4", "29", "36", "20", "97", "51532019170", "+1", "0", "-1"]);
  assert.deepEqual([...new Set(values)].sort(), [...allowed].sort());
  for (const evidence of Object.values(VERIFIED)) assert.ok(page.includes(evidence), "missing verified evidence: " + evidence);
  assert.match(page, /12\/12, 28\/28, and 8\/8 counts are prior reported results, not reruns against this baseline/i);
});

test("page contains no external URLs or external endpoint references", () => {
  assert.equal(/https?:\/\//i.test(page), false);
  assert.equal(page.toLowerCase().includes("www."), false);
  assert.equal(/(?:src|href)\s*=\s*["']\/\//i.test(page), false);
});

test("page contains no telemetry, analytics, tracking, or beacon code", () => {
  const lower = page.toLowerCase();
  for (const token of ["sendbeacon", "google-analytics", "gtag(", "analytics", "telemetry", "tracking pixel"]) {
    assert.equal(lower.includes(token), false, "unexpected telemetry marker: " + token);
  }
});

test("required abstains and live hosting status remain visible", () => {
  for (const phrase of [
    "not sixteen live LLMs",
    "local core is not connected",
    "TUF audit has not yet been run",
    "GitHub Pages was last verified live via GitHub Actions"
  ]) assert.ok(page.toLowerCase().includes(phrase.toLowerCase()), "missing honest abstain: " + phrase);
  assert.match(page, /December 23, 2026/i);
  assert.match(page, /f9e9005886bfe5faf05d042c0922d7c735cc60da/);
  assert.match(page, /b20f497f91f979b9233ccd9685a1a6074eee2e91/);
  assert.doesNotMatch(page, /GitHub Pages is not enabled|This page does not enable hosting|MEASURED · BRANCH CONTENT/i);
});

test("the ternary gate and Triad roles are explicit", () => {
  for (const token of ["+1", "0", "-1", "ALLOW", "ABSTAIN", "DENY", "Ada Lovelace", "Alan Turing", "John von Neumann"]) {
    assert.ok(page.includes(token), "missing gate or Triad token: " + token);
  }
});

test("each content section has a measured, claimed, or abstain classification", () => {
  const sections = [...page.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)].map(m => m[1]);
  assert.ok(sections.length >= 6);
  for (const [index, section] of sections.entries()) {
    assert.match(section, /class="tag (?:measured|claimed|abstain)"/i, "unlabelled section " + index);
  }
  assert.match(page, /class="tag (?:measured|claimed|abstain)"/i);
});

test("life-first purpose is framed as mission, not achieved impact", () => {
  assert.match(page, /protect children and families/i);
  assert.match(page, /bring soldiers home safely/i);
  assert.match(page, /not outcomes claimed as already achieved/i);
  assert.match(page, /No client deployment, revenue, lives saved, or families served is claimed/i);
});

test("proof page meets baseline accessibility and responsive-layout checks", () => {
  assert.match(page, /<html lang="en">/i);
  assert.match(page, /name="viewport"/i);
  assert.match(page, /href="#main"/i);
  assert.match(page, /id="main"/i);
  assert.match(page, /:focus-visible/i);
  assert.match(page, /<main\b/i);
  assert.match(page, /<caption>/i);
  assert.match(page, /scope="col"/i);
  assert.match(page, /overflow-x:auto/i);
  assert.match(page, /repeat\(auto-fit/i);
});

test("existing Swarm16 index links to the proof page", () => {
  assert.match(index, /href="\.\/*proof\.html"/i);
});

test("online README links to the proof page and exact test command", () => {
  assert.match(readme, /proof\.html/i);
  assert.match(readme, /node --test UnifiedField\/AgentHive\/online\/proof\.test\.mjs/);
});

test("local verifier is read-only and has no network or third-party dependencies", () => {
  assert.match(verifier, /node:fs\/promises/);
  assert.doesNotMatch(verifier, /fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\s*\(|child_process/i);
});

test("next-slices queue ranks follow-up work and states evidence limits", () => {
  for (const phrase of [
    "Independent proof-page verification",
    "Browser and accessibility review",
    "TUF host audit and Ethernet state measurement",
    "Local-core boundary specification",
    "Human approval and attestation identity",
    "Egress and telemetry enforcement",
    "Registry reconciliation and component integration",
    "not a claim that any item below is complete"
  ]) assert.ok(nextSlices.includes(phrase), "missing next-slice item: " + phrase);
});

test("experience layer provides a guest-first threshold, storyboard, and nine identity-neutral seats", () => {
  assert.match(index, /Step beyond the familiar/i);
  assert.match(page, /A journey, not a dashboard/i);
  assert.match(page, /GUEST STORYBOARD/i);
  for (let n = 1; n <= 9; n++) assert.match(page, new RegExp("nine-0" + n));
  assert.match(experienceModule, /EXPERIENCE_TOPOLOGY/);
  assert.match(experienceModule, /identity:null/);
  assert.match(page, /Zazo · topology steward/i);
});

test("Walt Disney emulation is a bounded Dreamer Realist Critic design lens", () => {
  for (const stage of ["Dreamer", "Realist", "Critic"]) {
    assert.ok(page.includes(stage), "missing experience stage: " + stage);
    assert.ok(index.includes(stage), "index missing experience stage: " + stage);
  }
  assert.match(page, /Walt Disney emulation/i);
  assert.match(page, /not the historical person, endorsement, or live agent/i);
  assert.match(experienceModule, /isHistoricalPerson:false/);
});

test("experience motion respects reduced-motion preferences and remains keyboard accessible", () => {
  for (const source of [index, page]) {
    assert.match(source, /prefers-reduced-motion:reduce/i);
    assert.match(source, /prefers-reduced-motion:no-preference/i);
    assert.match(source, /:focus-visible/i);
  }
  assert.match(page, /aria-labelledby="welcome-title"/i);
  assert.match(page, /href="#journey"/i);
  assert.match(page, /id="nine-zazo-presence"/i);
});

test("experience and proof preserve classifications, abstains, no-external policy, and stale-claim rejection", () => {
  for (const source of [index, page]) {
    assert.doesNotMatch(source, /https?:\/\//i);
    assert.doesNotMatch(source, /www\./i);
    assert.doesNotMatch(source, /sendBeacon|google-analytics|gtag\(|analytics\.js|tracking pixel/i);
    assert.doesNotMatch(source, /GitHub Pages is not enabled|This page does not enable hosting|MEASURED · BRANCH CONTENT/i);
  }
  for (const phrase of ["not sixteen live LLMs", "local core is not connected", "TUF audit has not yet been run", "No lives saved, revenue, or families served are claimed"]) assert.ok(page.includes(phrase));
  for (const section of [...page.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)].map(m => m[1])) assert.match(section, /class="tag (?:measured|claimed|abstain)"/i);
});


test("OASIS Osiris chamber preserves symbolic motifs, accessible presentation, and honest provider limits", () => {
  for (const phrase of ["OASIS · The Chamber of Reassembly", "Darkness", "Light", "digital pyramid mirrors", "Entangled threads", "heart weighed against the feather", "truth-judgment metaphor", "CONTEMPORARY MOTIF APPROXIMATION", "HISTORICAL EXACTNESS UNVERIFIED", "LIVE OASIS GENERATION NOT CONNECTED", "fake-provider-only"]) {
    assert.ok((page + index + experienceModule).toLowerCase().includes(phrase.toLowerCase()), "missing chamber contract: " + phrase);
  }
  assert.match(page, /aria-labelledby="oasis-title"/i);
  assert.match(page, /aria-label="Two stylized digital pyramid mirrors/i);
  assert.match(page, /<title id="threads-title">Entangled threads of reassembly<\/title>/i);
  assert.match(page, /prefers-reduced-motion:reduce/i);
  assert.match(experienceModule, /OASIS_CHAMBER_EXPERIENCE/);
  assert.match(experienceModule, /glyphExactness:"unverified"/);
  assert.match(experienceModule, /liveOasisGeneration:false/);
  for (const section of [...page.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/gi)].map(m => m[1])) assert.match(section, /class="tag (?:measured|claimed|abstain)"/i);
});

test("OASIS local facade joins browse, verified-open, integrity, and job lifecycle without a default provider", async () => {
  const facade = await readFile(new URL("../../../src/oasis/experience.py", here), "utf8");
  const oasisReadme = await readFile(new URL("../../../src/oasis/README.md", here), "utf8");
  assert.match(facade, /class OASISExperience/);
  assert.match(facade, /def open_verified/);
  assert.match(facade, /def verify_cache/);
  assert.match(facade, /provider: GenerationProvider/);
  assert.match(facade, /provider_bundled.*False/s);
  assert.match(oasisReadme, /fake provider exists only in tests/i);
  assert.match(page, /OASISExperience/);
  assert.match(page, /absolute cache paths/i);
  assert.match(page, /FAKE PROVIDER TESTS ONLY/);
});

test("Nine and Zazo presence snapshot keeps live presence and audio explicitly unverified", async () => {
  const signal = await readFile(new URL("../../NineZazo/presence-signal.cjs", here), "utf8");
  const signalTests = await readFile(new URL("../../NineZazo/presence-signal.test.cjs", here), "utf8");
  assert.match(signal, /buildPresenceSignalSnapshot/);
  assert.match(signal, /liveAudioStreams: 0/);
  assert.match(signal, /livePresenceVerified: false/);
  assert.match(signal, /transportConnected: false/);
  assert.match(signalTests, /initial snapshot shows all Nine plus Zazo slots unknown/);
  assert.match(page, /Live Muse-to-Muse audio remains <strong>0<\/strong>/);
  assert.match(page, /127\.0\.0\.1/);
  assert.match(page, /LIVE SEAT PRESENCE NOT VERIFIED/);
});

test("current main and prior Pages deployment are distinguished", () => {
  assert.match(page, /b20f497f91f979b9233ccd9685a1a6074eee2e91/);
  assert.match(page, /f9e9005886bfe5faf05d042c0922d7c735cc60da/);
  assert.match(page, /This feature branch is not deployed/);
  assert.match(page, /current main has since advanced/i);
  assert.match(page, /4\/4 CI lanes; 97\/97 tests/i);
  assert.match(page, /Oasis 29\/29/);
  assert.match(page, /NineZazo \+ Presence Fabric 36\/36/);
  assert.match(page, /AgentHive 12\/12/);
  assert.match(page, /proof site 20\/20/);
});
