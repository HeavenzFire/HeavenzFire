'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, 'pages.yml'), 'utf8');
const checkout = workflow.match(/- name: Checkout without submodules[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';
const upload = workflow.match(/- name: Upload proof site artifact[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';

test('checkout explicitly disables submodules', () => {
  assert.match(checkout, /uses: actions\/checkout@v4/);
  assert.match(checkout, /submodules:\s*false/);
  assert.doesNotMatch(checkout, /submodules:\s*true/);
});

test('artifact publishes only proof, index, and Swarm16 browser module', () => {
  assert.match(upload, /uses: actions\/upload-pages-artifact/);
  const block = upload.match(/path:\s*\|\n((?:\s{12}.*\n)+)/)?.[1] || '';
  const paths = block.trim().split('\n').map(line => line.trim());
  assert.deepEqual(paths, [
    'UnifiedField/AgentHive/online/index.html',
    'UnifiedField/AgentHive/online/proof.html',
    'UnifiedField/AgentHive/online/swarm16.mjs'
  ]);
  assert.equal((workflow.match(/uses: actions\/upload-pages-artifact/g) || []).length, 1);
});

test('workflow uses the official Pages configure and deploy actions', () => {
  assert.match(workflow, /uses: actions\/configure-pages@/);
  assert.match(workflow, /uses: actions\/deploy-pages@/);
});

test('permissions are least-privilege for Pages deployment', () => {
  const block = workflow.match(/^permissions:\n((?:  .*\n)*)/m)?.[1] || '';
  assert.match(block, /contents:\s*read/);
  assert.match(block, /pages:\s*write/);
  assert.match(block, /id-token:\s*write/);
  assert.doesNotMatch(block, /contents:\s*write|administration|packages:\s*write/);
});

test('deployment is serialized with cancellation of superseded runs', () => {
  assert.match(workflow, /concurrency:[\s\S]*?group:\s*["']github-pages["']/);
  assert.match(workflow, /cancel-in-progress:\s*true/);
});

test('main pushes for the proof directory trigger deployment', () => {
  assert.match(workflow, /branches:\s*\["main"\]/);
  assert.match(workflow, /UnifiedField\/AgentHive\/online\/\*\*/);
  assert.match(workflow, /workflow_dispatch:/);
});

test('the workflow contains no external endpoint or telemetry integration', () => {
  assert.doesNotMatch(workflow, /https?:\/\/|\bwww\./i);
  assert.doesNotMatch(workflow, /sendBeacon|google-analytics|gtag\(|telemetry|tracking-pixel|pixel\.gif/i);
  assert.doesNotMatch(workflow, /curl\s|wget\s|Invoke-WebRequest/i);
});

test('the boundary test runs before artifact upload', () => {
  assert.ok(workflow.indexOf('node --test .github/workflows/pages.test.cjs') < workflow.indexOf('uses: actions/upload-pages-artifact'));
});

test('published proof identifies the protected main baseline and supplied test record', () => {
  const proof = fs.readFileSync(path.join(__dirname, '../../UnifiedField/AgentHive/online/proof.html'), 'utf8');
  assert.ok(proof.includes('87dce76796f0d0e13b487b8c0758ab44a0bf98b3'));
  assert.ok(proof.includes('12/12') && proof.includes('28/28') && proof.includes('8/8'));
});
