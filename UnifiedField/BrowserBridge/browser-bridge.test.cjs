'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SCHEMA, createTaskRecord } = require('./task-record.js');

test('browser bridge emits the shared proposed/pending contract', () => {
  const task = createTaskRecord('Reviewed page excerpt', 20);
  assert.equal(task.schema, 'heavenzfire.shared-task.v1');
  assert.equal(task.source, 'heavenzfire-browser-bridge');
  assert.equal(task.status, 'proposed');
  assert.equal(task.approvalState, 'pending');
  assert.equal(task.metadata.proposalChars, 20);
  assert.equal(task.goal, 'Reviewed page excerpt');
  assert.ok(task.taskId);
  assert.ok(task.createdAt);
});

test('proposal goal is bounded and cannot be empty', () => {
  assert.throws(() => createTaskRecord('  '), /non-empty/);
  assert.throws(() => createTaskRecord('x'.repeat(12001)), /12000/);
  assert.throws(() => createTaskRecord('ok', 12001), /proposalChars/);
});

test('extension uses only activeTab/scripting and explicit loopback services', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting'].sort());
  assert.deepEqual([...manifest.host_permissions].sort(), [
    'http://127.0.0.1:18795/*',
    'http://127.0.0.1:18799/*',
    'http://127.0.0.1:18995/*'
  ].sort());
  assert.equal(manifest.permissions.includes('tabs'), false);
  assert.equal(manifest.host_permissions.includes('<all_urls>'), false);
  assert.equal(manifest.content_security_policy.extension_pages.includes("'unsafe-eval'"), false);
});

test('submission is a user-click action and no automatic page script is registered', () => {
  const popup = fs.readFileSync(path.join(__dirname, 'popup.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
  assert.match(popup, /submitButton\.addEventListener\('click'/);
  assert.match(popup, /http:\/\/127\.0\.0\.1:18799\/api\/tasks/);
  assert.equal(Object.prototype.hasOwnProperty.call(manifest, 'content_scripts'), false);
  assert.equal(SCHEMA, 'heavenzfire.shared-task.v1');
});
test('popup status displays the configured loopback inbox port accessibly', () => {
  const popupHtml = fs.readFileSync(path.join(__dirname, 'popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(__dirname, 'popup.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
  const endpointMatch = popupJs.match(/const UNIFIED_FIELD_TASK_ENDPOINT = '([^']+)';/);
  assert.ok(endpointMatch, 'popup must declare its loopback task endpoint');
  const endpoint = new URL(endpointMatch[1]);
  const statusMatch = popupHtml.match(/<p id="status"([^>]*)>([\s\S]*?)<\/p>/);
  assert.ok(statusMatch, 'popup must include a visible status element');
  assert.match(statusMatch[1], /\brole="status"/);
  assert.match(statusMatch[1], /\baria-live="polite"/);
  assert.equal(statusMatch[2].trim(), 'Local inbox: 127.0.0.1:' + endpoint.port);
  assert.ok(manifest.host_permissions.includes(endpoint.origin + '/*'));
});