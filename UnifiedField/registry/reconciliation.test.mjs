import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { validateRegistry } from "./registry.mjs";

const root = new URL("../../", import.meta.url);
const registry = JSON.parse(await readFile(new URL("./components.json", import.meta.url), "utf8"));
const reconciliation = JSON.parse(await readFile(new URL("./reconciliation.json", import.meta.url), "utf8"));
const ids = registry.components.map(component => component.id);

test("source commit provenance is complete and exact", () => {
  assert.equal(registry.provenance.source_commits.registry.full, "8bbaa284d2dd08827f0df210e940eb7e87204fdf");
  assert.equal(registry.provenance.source_commits.christmas.full, "acfeb6b5e59c0eec038704b8c4de0138800f4fe4");
  assert.equal(reconciliation.sources.length, 2);
  assert.deepEqual(reconciliation.sources.map(source => source.full_sha), [
    "8bbaa284d2dd08827f0df210e940eb7e87204fdf",
    "acfeb6b5e59c0eec038704b8c4de0138800f4fe4"
  ]);
});

test("all 30 canonical registry entries are unique and valid", () => {
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(registry.provenance.preserved_registry_component_count, 30);
  assert.equal(validateRegistry(registry).valid, true);
});

test("every measured evidence path resolves inside the repository", async () => {
  for (const component of registry.components.filter(item => item.status === "measured-in-repo")) {
    assert.ok(component.evidence_path, component.id + " missing evidence_path");
    assert.equal(component.evidence_path.startsWith("/") || component.evidence_path.split("/").includes(".."), false);
    await access(new URL("../../" + component.evidence_path, import.meta.url));
  }
});

test("Christmas proof artifacts are present and linked from the retained README", async () => {
  const readme = await readFile(new URL("../AgentHive/online/README.md", import.meta.url), "utf8");
  const proof = await readFile(new URL("../AgentHive/online/proof.html", import.meta.url), "utf8");
  assert.match(readme, /Christmas proof page/);
  assert.match(readme, /proof\.html/);
  assert.match(proof, /Christmas Proof/);
  assert.match(proof, /0a1ee63d6ff8b576988f47e8810d02dcd4084f06/);
});

test("reconciliation records all preserved source paths", () => {
  const registryPaths = reconciliation.sources[0].preserved_paths;
  const christmasPaths = reconciliation.sources[1].preserved_paths;
  assert.deepEqual(registryPaths, [
    "UnifiedField/registry/README.md",
    "UnifiedField/registry/components.json",
    "UnifiedField/registry/registry.mjs",
    "UnifiedField/registry/registry.test.mjs"
  ]);
  assert.deepEqual(christmasPaths, [
    "UnifiedField/AgentHive/online/README.md",
    "UnifiedField/AgentHive/online/proof.html",
    "UnifiedField/AgentHive/online/NEXT-SLICES.md",
    "UnifiedField/AgentHive/online/proof.test.mjs",
    "UnifiedField/AgentHive/online/proof-verify.mjs"
  ]);
});

test("the committed schema requires provenance and the component contract", async () => {
  const schema = JSON.parse(await readFile(new URL("./registry.schema.json", import.meta.url), "utf8"));
  assert.ok(schema.required.includes("provenance"));
  assert.ok(schema.properties.components.items.required.includes("id"));
  assert.ok(schema.properties.components.items.required.includes("status"));
  assert.ok(schema.properties.components.items.required.includes("depends_on"));
});

test("all preserved Christmas source artifacts exist and local README links resolve", async () => {
  for (const path of reconciliation.sources[1].preserved_paths) {
    await access(new URL("../../" + path, import.meta.url));
  }
  const readme = await readFile(new URL("../AgentHive/online/README.md", import.meta.url), "utf8");
  for (const link of ["./proof.html", "./NEXT-SLICES.md"]) {
    assert.ok(readme.includes("(" + link + ")"), "broken or missing local link: " + link);
  }
});
