'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflowDir = path.resolve(__dirname, '../../.github/workflows');
const normalizeWorkflow = source => source.replace(/\r\n/g, '\n');
const hive = normalizeWorkflow(fs.readFileSync(path.join(workflowDir, 'cloud-agent-hive.yml'), 'utf8'));
const orchestrator = normalizeWorkflow(fs.readFileSync(path.join(workflowDir, 'cloud-agent-orchestrator.yml'), 'utf8'));

for (const [name, workflow] of [['cloud-agent-hive', hive], ['cloud-agent-orchestrator', orchestrator]]) {
  test(name + ' grants no GITHUB_TOKEN permissions', () => {
    assert.match(workflow, /^permissions:\s*\{\s*\}\s*$/m);
    assert.doesNotMatch(workflow, /^permissions:\s*$/m);
    assert.doesNotMatch(workflow, /^\s+(?:contents|actions|checks|deployments|id-token|issues|packages|pull-requests|security-events):\s*(?:write|read|admin)/m);
  });

  test(name + ' fetches the exact commit without checkout credentials', () => {
    assert.match(workflow, /git -c protocol\.version=2 fetch --no-tags --no-recurse-submodules --depth=1 origin "\$\{GITHUB_SHA\}"/);
    assert.match(workflow, /test "\$\(git rev-parse HEAD\)" = "\$\{GITHUB_SHA\}"/);
    assert.doesNotMatch(workflow, /uses:\s*actions\/checkout/);
  });

  test(name + ' does not expose secrets to validation or approval-only jobs', () => {
    const executionJob = workflow.indexOf(name === 'cloud-agent-hive' ? '  cloud-hive:' : '  orchestrate:');
    assert.ok(executionJob > 0, 'execution job must be present');
    assert.doesNotMatch(workflow.slice(0, executionJob), /secrets\./);
  });

  test(name + ' requires explicit workflow-dispatch approval on the designated branch', () => {
    const executionJob = workflow.slice(workflow.indexOf(name === 'cloud-agent-hive' ? '  cloud-hive:' : '  orchestrate:'));
    assert.match(executionJob, /github\.event_name == 'workflow_dispatch'/);
    assert.match(executionJob, /inputs\.approve_execution == true/);
    assert.match(executionJob, /github\.ref == 'refs\/heads\/fix\/hive-orchestrator-ready'/);
  });
}

const explicitReadWorkflows = [
  'avatar-body-container.yml', 'avatar-body.yml', 'blank.yml', 'browser-bridge-mv3.yml',
  'goetia-catalogue.yml', 'guest-presence.yml', 'hearth-shield-physics.yml',
  'heavenzfire-voice.yml', 'pdac-prototype.yml', 'selene-world.yml',
  'sophia-room-g3.yml', 'unified-field-cross-repo.yml',
  'unified-field-registry.yml', 'w4-3-physiology-tests.yml'
];

test('remaining checkout workflows declare only the required contents:read token scope', () => {
  for (const filename of explicitReadWorkflows) {
    const workflow = normalizeWorkflow(fs.readFileSync(path.join(workflowDir, filename), 'utf8'));
    const permissionBlock = workflow.match(/^permissions:\n((?:  [a-z-]+: (?:read|write|none)\n)+)/m);
    assert.ok(permissionBlock, filename + ' must declare a permission mapping');
    assert.deepEqual(
      permissionBlock[1].trim().split('\n'),
      ['contents: read'],
      filename + ' must grant exactly contents: read'
    );
  }
});


test('every workflow has an explicit top-level token permission declaration', () => {
  const files = fs.readdirSync(workflowDir).filter(name => /\.ya?ml$/i.test(name));
  assert.ok(files.length > 0, 'workflow inventory must not be empty');
  for (const filename of files) {
    const workflow = fs.readFileSync(path.join(workflowDir, filename), 'utf8');
    assert.match(workflow, /^permissions:/m, filename + ' must declare top-level permissions');
    const lines = workflow.split(/\r?\n/);
    const topLevelPermissionDeclarations = lines.filter(line => /^permissions:/.test(line));
    assert.equal(topLevelPermissionDeclarations.length, 1, filename + ' must declare exactly one top-level permissions key');
    const start = lines.findIndex(line => /^permissions:/.test(line));
    assert.ok(start >= 0, filename + ' must declare top-level permissions');
    const entries = [];
    if (/^permissions:\s*\{\s*\}\s*(?:#.*)?$/.test(lines[start])) {
      // An explicit empty map grants no token permissions.
    } else {
      assert.match(lines[start], /^permissions:\s*(?:#.*)?$/, filename + ' must use an empty map or a permission mapping');
      for (let i = start + 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (!line.trim() || /^\s*#/.test(line)) continue;
        if (!/^\s/.test(line)) break;
        const entry = line.match(/^  ([a-z-]+):\s*(read|write|none)\s*(?:#.*)?$/);
        assert.ok(entry, filename + ' has a malformed or nested permission entry: ' + line);
        entries.push(entry[1] + ': ' + entry[2]);
      }
      assert.ok(entries.length > 0, filename + ' must declare permissions explicitly or use permissions: {}');
    }
    assert.equal(new Set(entries.map(entry => entry.split(':')[0])).size, entries.length, filename + ' has duplicate permission keys');
    const writes = entries.filter(line => /\bwrite$/.test(line));
    const permittedWrites = {
      'codeql.yml': ['security-events: write'],
      'pages.yml': ['pages: write', 'id-token: write']
    };
    assert.deepEqual(writes.sort(), (permittedWrites[filename] || []).slice().sort(), filename + ' has an unapproved top-level write scope');
    const permittedAdditionalCapabilities = {
      'codeql.yml': ['actions: read', 'security-events: write'],
      'heavenzfire-autonomous-worker.yml': ['pull-requests: read'],
      'pages.yml': ['id-token: write', 'pages: write']
    };
    const additionalCapabilities = entries
      .filter(line => line !== 'contents: read')
      .sort();
    assert.deepEqual(
      additionalCapabilities,
      (permittedAdditionalCapabilities[filename] || []).slice().sort(),
      filename + ' has an unapproved top-level capability'
    );
  }
});
