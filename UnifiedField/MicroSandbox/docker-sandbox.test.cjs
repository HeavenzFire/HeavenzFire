'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildDockerArgs, validateImage, inspectWorkspace, createMicroSandbox } = require('./docker-sandbox.cjs');

const IMAGE = 'ghcr.io/heavenzfire/node-runner@sha256:' + 'a'.repeat(64);

test('requires immutable image digest', () => {
  assert.equal(validateImage(IMAGE), IMAGE);
  assert.throws(() => validateImage('node:22'), /pinned by sha256/);
});

test('Docker policy disables network, writes, capabilities, and privilege escalation', () => {
  const args = buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-test', paths: ['a.test.cjs'] });
  for (const flag of ['--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '64']) {
    assert.ok(args.includes(flag), 'missing policy flag ' + flag);
  }
  assert.ok(args.some(value => value.endsWith(',readonly')));
  assert.ok(args.includes('--memory'));
  assert.ok(args.includes('--cpus'));
});

test('node-check profile checks every selected source file without a shell', () => {
  const args = buildDockerArgs({
    image: IMAGE,
    workspace: '/tmp/work',
    profile: 'node-check',
    paths: ['src/a.cjs', 'src/b.js']
  });
  assert.equal(args[args.indexOf('node') + 1], '-e');
  assert.ok(args.includes('/workspace/src/a.cjs'));
  assert.ok(args.includes('/workspace/src/b.js'));
  assert.ok(!args.includes('sh'));
});

test('rejects traversal, absolute paths, unsupported extensions, and shell-like profiles', () => {
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-check', paths: ['../evil.cjs'] }));
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-check', paths: ['/tmp/evil.cjs'] }));
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-check', paths: ['x.ps1'] }));
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'shell', paths: ['x.cjs'] }));
});

test('rejects symlinks and excludes credential files from workspace accounting', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-'));
  try {
    await fs.writeFile(path.join(root, 'safe.cjs'), '1');
    await fs.writeFile(path.join(root, '.env'), 'not-counted');
    const checked = await inspectWorkspace(root);
    assert.equal(checked.bytes, 1);
    const target = path.join(root, 'target.cjs');
    await fs.writeFile(target, 'x');
    await fs.symlink(target, path.join(root, 'link.cjs'));
    await assert.rejects(inspectWorkspace(root), /symlink_rejected/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('staged workspace excludes credentials and dependency trees', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-stage-'));
  const staged = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-copy-'));
  try {
    await fs.writeFile(path.join(root, 'safe.cjs'), 'safe');
    await fs.writeFile(path.join(root, '.env'), 'TOP_SECRET=do-not-copy');
    await fs.mkdir(path.join(root, 'node_modules'));
    await fs.writeFile(path.join(root, 'node_modules', 'package.js'), 'not copied');
    const { stageWorkspace } = require('./docker-sandbox.cjs');
    const result = await stageWorkspace(root, path.join(staged, 'workspace'));
    assert.equal(await fs.readFile(path.join(result.stagedPath, 'safe.cjs'), 'utf8'), 'safe');
    await assert.rejects(fs.stat(path.join(result.stagedPath, '.env')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(result.stagedPath, 'node_modules')), { code: 'ENOENT' });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(staged, { recursive: true, force: true });
  }
});

test('runner reports evidence from the injected isolated executor', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-run-'));
  try {
    await fs.writeFile(path.join(root, 'ok.test.cjs'), '/* test */');
    let called = false;
    const sandbox = createMicroSandbox({
      image: IMAGE,
      execute: async (command, args) => {
        called = command === 'docker' && args.includes('--network') && args.includes('none');
        return { code: 0, stdout: 'PASS', stderr: '' };
      }
    });
    const result = await sandbox.run({ workspace: root, profile: 'node-test', paths: ['ok.test.cjs'] });
    assert.equal(called, true);
    assert.equal(result.passed, true);
    assert.equal(result.isolation, 'docker-container-network-disabled-readonly-staged-workspace');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
