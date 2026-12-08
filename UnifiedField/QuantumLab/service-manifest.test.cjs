'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { manifest, overviewEndpoints, buildTargets, validateManifest } = require('./service-manifest.cjs');

test('service manifest declares unique overview and build-target IDs', () => {
  assert.equal(validateManifest(manifest), true);
  assert.equal(new Set(overviewEndpoints.map(x => x.id)).size, overviewEndpoints.length);
  assert.equal(new Set(buildTargets.map(x => x.id)).size, buildTargets.length);
  assert.equal(new Set(overviewEndpoints.map(x => new URL(x.url).port)).size, overviewEndpoints.length);
  assert.equal(new Set(buildTargets.map(x => new URL(x.url).port)).size, buildTargets.length);
  for (const item of [...overviewEndpoints, ...buildTargets]) assert.ok(Array.isArray(item.dependsOn));
});

test('all dashboard service probes are loopback-only and explicitly reachability-scoped', () => {
  for (const service of [...overviewEndpoints, ...buildTargets]) {
    const url = new URL(service.url);
    assert.equal(url.protocol, 'http:');
    assert.equal(url.hostname, '127.0.0.1');
    assert.ok(Number(url.port) > 0);
    assert.equal(service.healthSemantics, 'http_reachability_only');
    assert.ok(['required', 'optional'].includes(service.requirement));
  }
});

test('current orchestrator probe is not silently mapped to the legacy port', () => {
  const current = overviewEndpoints.find(x => x.id === 'orchestrator');
  const legacy = overviewEndpoints.find(x => x.id === 'legacy-orchestrator');
  assert.equal(new URL(current.url).port, '18797');
  assert.equal(new URL(legacy.url).port, '8788');
});

test('sixteen-role workflow is represented as a CLI, not a fake HTTP agent pool', () => {
  const workflow = manifest.workflows.find(x => x.id === 'sixteen-role-dag');
  assert.equal(workflow.kind, 'cli');
  assert.equal(workflow.entrypoint, 'sixteen-role-orchestrator.cjs');
  assert.match(workflow.note, /logical DAG roles/);
});

test('dashboard consumes the manifest for overview and build readiness probes', () => {
  const source = fs.readFileSync(path.join(__dirname, 'UnifiedField-Dashboard-Server.cjs'), 'utf8');
  assert.match(source, /require\('\.\/service-manifest\.cjs'\)/);
  assert.match(source, /const endpoints=overviewEndpoints/);
  assert.match(source, /const targets=buildTargets/);
});

test('manifest rejects non-loopback URLs and duplicate identifiers', () => {
  const invalid = structuredClone(manifest);
  invalid.overviewEndpoints[0].url = 'http://example.com/health';
  assert.throws(() => validateManifest(invalid), /loopback/);
  const duplicate = structuredClone(manifest);
  duplicate.buildTargets[1].id = duplicate.buildTargets[0].id;
  assert.throws(() => validateManifest(duplicate), /duplicate id/);
  const badDependency = structuredClone(manifest);
  badDependency.overviewEndpoints.find(x => x.id === 'gateway').dependsOn = ['missing-service'];
  assert.throws(() => validateManifest(badDependency), /unknown dependency/);
});
