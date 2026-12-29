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

test('artifact stages only proof, index, and Swarm16 module into one directory', () => {
  const stage = workflow.match(/- name: Stage proof site artifact[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';
  assert.match(stage, /site_dir="\$\{RUNNER_TEMP\}\/heavenzfire-pages-site"/);
  assert.match(stage, /mkdir -p "\$site_dir"/);
  for (const file of ['index.html', 'proof.html', 'swarm16.mjs']) {
    assert.match(stage, new RegExp('cp UnifiedField/AgentHive/online/' + file + ' "\\$site_dir/' + file + '"'));
  }
  assert.equal((stage.match(/\bcp\s/g) || []).length, 3);

  assert.match(upload, /uses: actions\/upload-pages-artifact/);
  assert.match(upload, /path:\s*\$\{\{ runner\.temp \}\}\/heavenzfire-pages-site/);
  assert.doesNotMatch(upload, /path:\s*\|/);
  assert.equal((workflow.match(/uses: actions\/upload-pages-artifact/g) || []).length, 1);
});

test('workflow contains no literal backslash-n sequences in artifact path configuration', () => {
  assert.doesNotMatch(upload, /\\n/);
  assert.doesNotMatch(workflow, /path:\s*[^\n]*\\n/);
});

test('workflow uses the official Pages configure and deploy actions', () => {
  assert.match(workflow, /uses: actions\/configure-pages@/);
  assert.match(workflow, /uses: actions\/deploy-pages@/);
});

test('permissions are least-privilege for Pages deployment', () => {
  const block = workflow.match(/^permissions:\r?\n((?:  .*\r?\n)*)/m)?.[1] || '';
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

const verifyWorkflow = fs.readFileSync(path.join(__dirname, 'pages-verify.yml'), 'utf8');

test('CI fetches the exact commit without submodules or persisted credentials', () => {
  const fetchStep = verifyWorkflow.match(/- name: Fetch source without submodules or credentials[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';
  assert.ok(fetchStep, 'manual source-fetch step must exist');
  assert.doesNotMatch(verifyWorkflow, /uses:\s*actions\/checkout/);
  assert.match(fetchStep, /git init/);
  assert.match(fetchStep, /git remote add origin https:\/\/github\.com\/HeavenzFire\/HeavenzFire\.git/);
  assert.match(fetchStep, /--no-recurse-submodules/);
  assert.match(fetchStep, /fetch[^\n]*"\$GITHUB_SHA"/);
  assert.match(fetchStep, /git rev-parse HEAD/);
});

test('CI verifies exact staged payload and relative references', () => {
  const stageStep = verifyWorkflow.match(/- name: Stage and verify exact Pages payload[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';
  for (const file of ['index.html', 'proof.html', 'swarm16.mjs']) {
    assert.ok(stageStep.includes(file), 'staging verification must include ' + file);
    assert.match(stageStep, new RegExp('cmp UnifiedField/AgentHive/online/' + file + ' "\\$site_dir/' + file + '"'));
  }
  assert.match(stageStep, /find "\$site_dir" -maxdepth 1 -type f/);
  assert.match(stageStep, /href="\.\/*proof\.html"/);
  assert.match(stageStep, /from "\.\/*swarm16\.mjs"/);
  assert.match(stageStep, /href="#main"/);
});


test('verification uploads the exact Pages artifact but never deploys it', () => {
  const uploadStep = verifyWorkflow.match(/- name: Upload Pages artifact for inspection only[\s\S]*?(?=\n      - name:|$)/)?.[0] || '';
  assert.match(uploadStep, /uses: actions\/upload-pages-artifact@/);
  assert.match(uploadStep, /path:\s*\$\{\{ runner\.temp \}\}\/heavenzfire-pages-site/);
  assert.doesNotMatch(verifyWorkflow, /uses:\s*actions\/deploy-pages/);
});
