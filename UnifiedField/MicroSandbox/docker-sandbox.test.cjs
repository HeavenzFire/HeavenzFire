'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildDockerArgs, validateImage, inspectWorkspace, createMicroSandbox, runProcess, parseDockerBytes, parseDockerStats, summarizeResourceSamples, MAX_OUTPUT_BYTES } = require('./docker-sandbox.cjs');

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
  assert.ok(args.some(value => value.startsWith('/tmp:rw,noexec,nosuid,nodev,size=64m,uid=65534')));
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

test('node-worker profile runs one fixed entrypoint with a validated JSON input path', () => {
  const args = buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-worker', paths: ['sandboxed-worker.cjs'], inputPath: 'task.json' });
  assert.deepEqual(args.slice(-3), ['node', '/workspace/sandboxed-worker.cjs', '/workspace/task.json']);
  assert.ok(args.includes('--network') && args.includes('none'));
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-worker', paths: ['a.cjs', 'b.cjs'], inputPath: 'task.json' }), /exactly one/);
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-worker', paths: ['a.cjs'], inputPath: '../task.json' }));
});

test('cidfile is attached to each disposable Docker invocation', () => {
  const cidfile = path.join(os.tmpdir(), 'hf-test-container.id');
  const args = buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-test', paths: ['a.test.cjs'], cidfile, containerName: 'hf-ms-test-123' });
  assert.equal(args[args.indexOf('--cidfile') + 1], cidfile);
  assert.equal(args[args.indexOf('--name') + 1], 'hf-ms-test-123');
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-test', paths: ['a.test.cjs'], containerName: '../bad' }), /container name invalid/);
  assert.throws(() => buildDockerArgs({ image: IMAGE, workspace: '/tmp/work', profile: 'node-test', paths: ['a.test.cjs'], cidfile: 'relative.id' }), /absolute/);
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
    assert.equal(result.cleanup, 'docker-auto-remove');
    assert.equal(result.isolation, 'docker-container-network-disabled-readonly-staged-workspace');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('timeout aborts Docker and force-removes the container using its cidfile', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-timeout-'));
  const containerId = 'b'.repeat(64);
  let cleanupArgs;
  try {
    await fs.writeFile(path.join(root, 'hang.test.cjs'), '/* synthetic hanging test */');
    const sandbox = createMicroSandbox({
      image: IMAGE,
      execute: async (command, args, options) => {
        if (args[0] === 'rm') {
          cleanupArgs = args;
          return { code: 0, stdout: containerId, stderr: '' };
        }
        const cidfile = args[args.indexOf('--cidfile') + 1];
        fsSync.writeFileSync(cidfile, containerId);
        return new Promise(resolve => {
          options.signal.addEventListener('abort', () => resolve({ code: 143, signal: 'SIGTERM', stdout: '', stderr: '' }), { once: true });
        });
      }
    });
    const result = await sandbox.run({ workspace: root, profile: 'node-test', paths: ['hang.test.cjs'], timeoutMs: 1000 });
    assert.equal(result.exitCode, 124);
    assert.equal(result.stderr, 'sandbox_timeout');
    assert.equal(result.cleanup, 'removed');
    assert.equal(result.passed, false);
    assert.deepEqual(cleanupArgs, ['rm', '--force', containerId]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('timeout confirms no container was created when cidfile is absent and Docker lists none', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-timeout-absent-'));
  try {
    await fs.writeFile(path.join(root, 'hang.test.cjs'), '/* synthetic hanging test */');
    const sandbox = createMicroSandbox({
      image: IMAGE,
      execute: async (command, args, options) => {
        if (args[0] === 'rm') return { code: 1, stdout: '', stderr: 'no such container' };
        if (args[0] === 'ps') return { code: 0, stdout: '', stderr: '' };
        return new Promise(resolve => options.signal.addEventListener('abort', () => resolve({ code: 143, stdout: '', stderr: '' }), { once: true }));
      }
    });
    const result = await sandbox.run({ workspace: root, profile: 'node-test', paths: ['hang.test.cjs'], timeoutMs: 1000 });
    assert.equal(result.exitCode, 124);
    assert.equal(result.cleanup, 'absent');
    assert.equal(result.passed, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('timeout fails closed when container removal cannot be confirmed', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-timeout-unconfirmed-'));
  try {
    await fs.writeFile(path.join(root, 'hang.test.cjs'), '/* synthetic hanging test */');
    const sandbox = createMicroSandbox({
      image: IMAGE,
      execute: async (command, args, options) => {
        if (args[0] === 'rm') return { code: 1, stdout: '', stderr: 'remove failed' };
        if (args[0] === 'ps') return { code: 0, stdout: 'c'.repeat(64), stderr: '' };
        fsSync.writeFileSync(args[args.indexOf('--cidfile') + 1], 'c'.repeat(64));
        return new Promise(resolve => options.signal.addEventListener('abort', () => resolve({ code: 143, stdout: '', stderr: '' }), { once: true }));
      }
    });
    const result = await sandbox.run({ workspace: root, profile: 'node-test', paths: ['hang.test.cjs'], timeoutMs: 1000 });
    assert.equal(result.cleanup, 'unconfirmed');
    assert.equal(result.passed, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('case-insensitive credential names and key suffixes are excluded from staging', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-secret-names-'));
  try {
    for (const name of ['.ENV', '.Env.local', 'id_rsa.key', 'server.pem', 'client.p12', 'signing.pfx']) {
      await fs.writeFile(path.join(root, name), 'secret');
    }
    await fs.writeFile(path.join(root, 'safe.cjs'), 'safe');
    const checked = await inspectWorkspace(root);
    assert.equal(checked.bytes, 4);
    const { stageWorkspace } = require('./docker-sandbox.cjs');
    const destination = path.join(root, '..', path.basename(root) + '-staged');
    try {
      const staged = await stageWorkspace(root, destination);
      for (const name of ['.ENV', '.Env.local', 'id_rsa.key', 'server.pem', 'client.p12', 'signing.pfx']) {
        await assert.rejects(fs.stat(path.join(staged.stagedPath, name)), { code: 'ENOENT' });
      }
      assert.equal(await fs.readFile(path.join(staged.stagedPath, 'safe.cjs'), 'utf8'), 'safe');
    } finally {
      await fs.rm(destination, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('process runner stops retaining stdout and stderr after the byte cap', async () => {
  const script = "process.stdout.write('x'.repeat(1024 * 1024)); process.stderr.write('y'.repeat(1024 * 1024));";
  const result = await runProcess(process.execPath, ['-e', script]);
  assert.equal(result.code, 125);
  assert.ok(Buffer.byteLength(result.stdout) <= MAX_OUTPUT_BYTES);
  assert.equal(result.stderr, 'sandbox_output_limit_exceeded');
});


test('Docker stats parser converts CPU and memory units into numeric evidence', () => {
  assert.equal(parseDockerBytes('1.5MiB'), 1572864);
  assert.equal(parseDockerBytes('2GB'), 2000000000);
  assert.equal(parseDockerBytes('invalid'), null);
  assert.deepEqual(parseDockerStats('25.50%|12.5MiB / 512MiB|2.44%'), {
    cpuPercent: 25.5,
    memoryUsedBytes: 13107200,
    memoryLimitBytes: 536870912,
    memoryPercent: 2.44
  });
  assert.equal(parseDockerStats('not docker stats'), null);
});

test('resource summary reports peak CPU and memory without inventing samples', () => {
  assert.deepEqual(summarizeResourceSamples([]), { status: 'unavailable', sampleCount: 0 });
  assert.deepEqual(summarizeResourceSamples([
    { cpuPercent: 20, memoryUsedBytes: 1024, memoryLimitBytes: 4096, memoryPercent: 25 },
    { cpuPercent: 80, memoryUsedBytes: 2048, memoryLimitBytes: 4096, memoryPercent: 50 }
  ]), {
    status: 'measured',
    sampleCount: 2,
    peakCpuPercent: 80,
    peakMemoryBytes: 2048,
    memoryLimitBytes: 4096,
    peakMemoryPercent: 50
  });
});

test('opt-in resource sampling captures Docker stats while a container is running', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-stats-'));
  const containerId = 'd'.repeat(64);
  try {
    await fs.writeFile(path.join(root, 'ok.test.cjs'), '/* test */');
    const sandbox = createMicroSandbox({
      image: IMAGE,
      execute: async (command, args) => {
        if (args[0] === 'stats') {
          return { code: 0, stdout: '37.5%|16MiB / 512MiB|3.13%', stderr: '' };
        }
        fsSync.writeFileSync(args[args.indexOf('--cidfile') + 1], containerId);
        await new Promise(resolve => setTimeout(resolve, 350));
        return { code: 0, stdout: 'PASS', stderr: '' };
      }
    });
    const result = await sandbox.run({
      workspace: root,
      profile: 'node-test',
      paths: ['ok.test.cjs'],
      sampleResources: true,
      resourceSampleIntervalMs: 100
    });
    assert.equal(result.passed, true);
    assert.equal(result.resourceMetrics.status, 'measured');
    assert.ok(result.resourceMetrics.sampleCount >= 1);
    assert.equal(result.resourceMetrics.peakCpuPercent, 37.5);
    assert.equal(result.resourceMetrics.peakMemoryBytes, 16 * 1024 * 1024);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
