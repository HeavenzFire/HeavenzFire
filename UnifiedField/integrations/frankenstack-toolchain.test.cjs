'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const manifestPath = path.join(__dirname, 'frankenstack-toolchain.v1.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

test('Frankenstack manifest declares the expected schema and control-plane authority', () => {
  assert.equal(manifest.schema, 'heavenzfire.frankenstack-toolchain.v1');
  assert.equal(manifest.control_plane.owner, 'HeavenzFire QuantumLab orchestrator');
  assert.equal(manifest.control_plane.default_network_access, 'deny');
  assert.equal(manifest.control_plane.untrusted_external_content, true);
  assert.equal(manifest.control_plane.release_authority, 'human-approved release gate');
});

test('all requested specialist tools are represented exactly once', () => {
  const ids = manifest.tools.map(tool => tool.id);
  for (const id of ['n8n', 'opencode', 'ollama', 'notebooklm', 'napkin-ai', 'ideogram', 'granola']) {
    assert.equal(ids.filter(candidate => candidate === id).length, 1, id);
  }
});

test('every adapter declares capability, status, permissions, and execution authority', () => {
  for (const tool of manifest.tools) {
    assert.ok(tool.capability, tool.id);
    assert.ok(tool.status, tool.id);
    assert.ok(Array.isArray(tool.permissions), tool.id);
    assert.ok(tool.execution_authority, tool.id);
  }
});

test('external creative and research tools cannot execute host actions', () => {
  for (const id of ['notebooklm', 'napkin-ai', 'ideogram', 'granola']) {
    const tool = manifest.tools.find(candidate => candidate.id === id);
    assert.equal(tool.execution_authority, 'none');
  }
});

test('dangerous actions remain explicitly denied by default', () => {
  for (const action of ['merge', 'deploy', 'delete', 'modify-secrets', 'change-network-exposure', 'run-unapproved-shell-command']) {
    assert.ok(manifest.deny_by_default_actions.includes(action), action);
  }
});

test('task lifecycle includes independent verification and recovery', () => {
  assert.ok(manifest.task_lifecycle.includes('VERIFY'));
  assert.ok(manifest.task_lifecycle.includes('CHALLENGE'));
  assert.ok(manifest.task_lifecycle.includes('RECOVER'));
});
