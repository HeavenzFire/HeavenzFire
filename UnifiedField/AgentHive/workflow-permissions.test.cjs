'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflowDir = path.resolve(__dirname, '../../.github/workflows');
const hive = fs.readFileSync(path.join(workflowDir, 'cloud-agent-hive.yml'), 'utf8');
const orchestrator = fs.readFileSync(path.join(workflowDir, 'cloud-agent-orchestrator.yml'), 'utf8');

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
    const workflow = fs.readFileSync(path.join(workflowDir, filename), 'utf8');
    assert.match(workflow, /^permissions:\n  contents: read\n/m, filename + ' must explicitly scope the token');
    assert.doesNotMatch(workflow, /^permissions:\n(?:  [a-z-]+: (?:write|admin)\n)+/m, filename + ' must not grant write/admin scopes');
  }
});
