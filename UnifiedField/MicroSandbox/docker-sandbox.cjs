'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const IMAGE_PATTERN = /^(?:[A-Za-z0-9][A-Za-z0-9._/:@-]{0,240}@sha256:[a-f0-9]{64}|sha256:[a-f0-9]{64})$/;
const CONTAINER_ID_PATTERN = /^[a-f0-9]{64}$/;
const MAX_WORKSPACE_BYTES = 128 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 256 * 1024;
const DENIED_NAMES = new Set(['.git', '.env', '.env.local', '.env.production', 'secrets', 'credentials', 'node_modules', '.ssh', '.aws', '.azure', '.docker', '.kube', '.gnupg', '.netrc', '.npmrc', '.pypirc', '.git-credentials']);

function isDeniedName(name) {
  const lower = name.toLowerCase();
  return DENIED_NAMES.has(lower) || lower.startsWith('.env.') || /(?:secret|credential|token|private[-_.]?key)/i.test(name) || /\.(?:pem|key|p12|pfx)$/i.test(name);
}

function validateImage(image) {
  if (typeof image !== 'string' || !IMAGE_PATTERN.test(image)) {
    throw new TypeError('MicroSandbox image must be pinned by sha256 digest');
  }
  return image;
}

function validateRelativePaths(paths, extensions) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 64) {
    throw new TypeError('paths must contain 1..64 relative file paths');
  }
  return paths.map(value => {
    if (typeof value !== 'string' || !value || path.isAbsolute(value) ||
        value.includes('\\') || !/^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/.test(value) ||
        value.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new TypeError('sandbox paths must be normalized relative paths');
    }
    if (!extensions.some(ext => value.endsWith(ext))) {
      throw new TypeError('unsupported sandbox file extension: ' + value);
    }
    return value;
  });
}

async function inspectWorkspace(root) {
  const absolute = path.resolve(root);
  const linkStat = await fs.lstat(absolute);
  if (linkStat.isSymbolicLink()) throw new Error('workspace_root_symlink_rejected');
  const stat = await fs.stat(absolute);
  if (!stat.isDirectory()) throw new TypeError('workspace must be a directory');
  let total = 0;
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (isDeniedName(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const info = await fs.lstat(full);
      if (info.isSymbolicLink()) throw new Error('workspace_symlink_rejected:' + path.relative(absolute, full));
      if (info.isDirectory()) await walk(full);
      else if (info.isFile()) {
        total += info.size;
        if (total > MAX_WORKSPACE_BYTES) throw new Error('workspace_size_limit_exceeded');
      } else throw new Error('workspace_special_file_rejected:' + path.relative(absolute, full));
    }
  }
  await walk(absolute);
  return { absolute, bytes: total };
}

async function stageWorkspace(root, destination) {
  const checked = await inspectWorkspace(root);
  await fs.mkdir(destination, { recursive: true });
  async function copyDir(source, target) {
    const entries = await fs.readdir(source, { withFileTypes: true });
    for (const entry of entries) {
      if (isDeniedName(entry.name)) continue;
      const from = path.join(source, entry.name);
      const to = path.join(target, entry.name);
      const info = await fs.lstat(from);
      if (info.isSymbolicLink()) throw new Error('workspace_symlink_rejected:' + path.relative(checked.absolute, from));
      if (info.isDirectory()) {
        await fs.mkdir(to, { recursive: true });
        await copyDir(from, to);
      } else if (info.isFile()) {
        await fs.copyFile(from, to);
      } else {
        throw new Error('workspace_special_file_rejected:' + path.relative(checked.absolute, from));
      }
    }
  }
  await copyDir(checked.absolute, destination);
  return { ...checked, stagedPath: destination };
}

function buildDockerArgs({ image, workspace, profile, paths, inputPath, cidfile, containerName }) {
  validateImage(image);
  const selected = profile === 'node-check'
    ? validateRelativePaths(paths, ['.js', '.cjs', '.mjs'])
    : profile === 'node-test'
      ? validateRelativePaths(paths, ['.test.js', '.test.cjs', '.test.mjs'])
      : profile === 'node-worker'
        ? validateRelativePaths(paths, ['.cjs'])
        : null;
  if (!selected) throw new TypeError('unsupported sandbox profile');
  if (profile === 'node-worker' && selected.length !== 1) throw new TypeError('node-worker requires exactly one fixed entrypoint');
  const safeInputPath = profile === 'node-worker'
    ? validateRelativePaths([inputPath], ['.json'])[0]
    : null;
  const command = profile === 'node-check'
    ? ['node', '-e', "const {spawnSync}=require('node:child_process'); for (const file of process.argv.slice(1)) { const r=spawnSync(process.execPath,['--check',file],{stdio:'inherit'}); if(r.error) throw r.error; if(r.status!==0) process.exit(r.status || 1); }", ...selected.map(p => '/workspace/' + p)]
    : profile === 'node-test'
      ? ['node', '--test', '--test-concurrency=1', ...selected.map(p => '/workspace/' + p)]
      : profile === 'node-worker'
        ? ['node', '/workspace/' + selected[0], '/workspace/' + safeInputPath]
        : null;
  const args = [
    'run', '--rm', '--pull=never', '--network', 'none', '--read-only',
    '--memory', '512m', '--memory-swap', '512m', '--cpus', '1',
    '--pids-limit', '64', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges', '--user', '65534:65534',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m,uid=65534,gid=65534,mode=1777',
    '--mount', 'type=bind,src=' + workspace + ',dst=/workspace,readonly'
  ];
  if (containerName !== undefined) {
    if (typeof containerName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(containerName)) throw new TypeError('sandbox container name invalid');
    args.push('--name', containerName);
  }
  if (cidfile !== undefined) {
    if (typeof cidfile !== 'string' || !path.isAbsolute(cidfile)) throw new TypeError('sandbox cidfile path must be absolute');
    args.push('--cidfile', cidfile);
  }
  return [...args, image, ...command];
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let stdout = Buffer.alloc(0);
    let stderr = Buffer.alloc(0);
    let overflow = false;
    const retainBounded = (current, chunk) => {
      const remaining = MAX_OUTPUT_BYTES - current.length;
      if (chunk.length > remaining) overflow = true;
      if (remaining <= 0) return current;
      return Buffer.concat([current, chunk.subarray(0, remaining)]);
    };
    child.stdout.on('data', chunk => { stdout = retainBounded(stdout, chunk); });
    child.stderr.on('data', chunk => { stderr = retainBounded(stderr, chunk); });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({
      code: overflow ? 125 : (Number.isInteger(code) ? code : 1),
      signal: signal || null,
      stdout: stdout.toString('utf8'),
      stderr: overflow ? 'sandbox_output_limit_exceeded' : stderr.toString('utf8')
    }));
  });
}

async function removeTimedOutContainer({ docker, cidfile, containerName, executionSettled, execute }) {
  let target = null;
  try {
    const raw = (await fs.readFile(cidfile, 'utf8')).trim();
    if (!CONTAINER_ID_PATTERN.test(raw)) return 'unconfirmed';
    target = raw;
  } catch (error) {
    if (!error || error.code !== 'ENOENT' || !containerName) return 'unconfirmed';
    target = containerName;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const run = async args => execute(docker, args, { signal: controller.signal });
  try {
    const removed = await run(['rm', '--force', target]);
    if (removed && removed.code === 0) return 'removed';

    const filter = target === containerName
      ? 'name=^/' + containerName + '$'
      : 'id=' + target;
    const listed = await run(['ps', '--all', '--filter', filter, '--format', '{{.ID}}']);
    if (!listed || listed.code !== 0) return 'unconfirmed';
    const ids = String(listed.stdout || '').trim().split(/\r?\n/).filter(Boolean);
    if (ids.length === 0) return executionSettled ? 'absent' : 'unconfirmed';
    if (ids.length !== 1 || !CONTAINER_ID_PATTERN.test(ids[0])) return 'unconfirmed';
    const retry = await run(['rm', '--force', ids[0]]);
    return retry && retry.code === 0 ? 'removed' : 'unconfirmed';
  } catch {
    return 'unconfirmed';
  } finally {
    clearTimeout(timer);
  }
}

function parseDockerBytes(value) {
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(B|kB|MB|GB|TB|KiB|MiB|GiB|TiB)\s*$/i.exec(String(value));
  if (!match) return null;
  const units = { b: 1, kb: 1000, mb: 1000 ** 2, gb: 1000 ** 3, tb: 1000 ** 4,
    kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };
  return Math.round(Number(match[1]) * units[match[2].toLowerCase()]);
}

function parseDockerStats(output) {
  const line = String(output || '').trim().split(/\r?\n/).pop();
  const match = /^([0-9]+(?:\.[0-9]+)?)%\|([^|]+)\|([0-9]+(?:\.[0-9]+)?)%$/.exec(line || '');
  if (!match) return null;
  const memory = /^\s*(.*?)\s*\/\s*(.*?)\s*$/.exec(match[2]);
  if (!memory) return null;
  const memoryUsedBytes = parseDockerBytes(memory[1]);
  const memoryLimitBytes = parseDockerBytes(memory[2]);
  if (memoryUsedBytes === null || memoryLimitBytes === null || memoryLimitBytes <= 0) return null;
  return Object.freeze({
    cpuPercent: Number(match[1]),
    memoryUsedBytes,
    memoryLimitBytes,
    memoryPercent: Number(match[3])
  });
}

function summarizeResourceSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return Object.freeze({ status: 'unavailable', sampleCount: 0 });
  }
  return Object.freeze({
    status: 'measured',
    sampleCount: samples.length,
    peakCpuPercent: Math.max(...samples.map(sample => sample.cpuPercent)),
    peakMemoryBytes: Math.max(...samples.map(sample => sample.memoryUsedBytes)),
    memoryLimitBytes: Math.max(...samples.map(sample => sample.memoryLimitBytes)),
    peakMemoryPercent: Math.max(...samples.map(sample => sample.memoryPercent))
  });
}

function createMicroSandbox(options = {}) {
  const image = validateImage(options.image || process.env.HF_MICROSANDBOX_IMAGE || '');
  const docker = options.docker || 'docker';
  const execute = options.execute || runProcess;
  return Object.freeze({
    async run({ workspace, profile, paths, inputPath, timeoutMs = 120000, signal: externalSignal, sampleResources = false, resourceSampleIntervalMs = 200 }) {
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 600000) {
        throw new RangeError('timeoutMs must be 1000..600000');
      }
      if (typeof sampleResources !== 'boolean') throw new TypeError('sampleResources must be boolean');
      if (!Number.isInteger(resourceSampleIntervalMs) || resourceSampleIntervalMs < 100 || resourceSampleIntervalMs > 5000) throw new RangeError('resourceSampleIntervalMs must be 100..5000');
      if (externalSignal !== undefined && (!externalSignal || typeof externalSignal.addEventListener !== 'function' || typeof externalSignal.aborted !== 'boolean')) {
        throw new TypeError('sandbox abort signal invalid');
      }
      const stageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-'));
      const staged = path.join(stageRoot, 'workspace');
      const cidfile = path.join(stageRoot, 'container.id');
      try {
        const checked = await stageWorkspace(workspace, staged);
        const containerName = 'hf-ms-' + path.basename(stageRoot).replace(/[^A-Za-z0-9_.-]/g, '-');
        const args = buildDockerArgs({ image, workspace: checked.stagedPath, profile, paths, inputPath, cidfile, containerName });
        const controller = new AbortController();
        let abortReason = null;
        const abortFromCaller = () => {
          abortReason = 'cancelled';
          controller.abort();
        };
        if (externalSignal) {
          if (externalSignal.aborted) abortFromCaller();
          else externalSignal.addEventListener('abort', abortFromCaller, { once: true });
        }
        const timer = setTimeout(() => {
          if (!controller.signal.aborted) {
            abortReason = 'timeout';
            controller.abort();
          }
        }, timeoutMs);
        let result;
        let execution;
        let executionSettled = false;
        let resourceSamplingStopped = false;
        const resourceSamples = [];
        let resourceSampler = Promise.resolve();
        try {
          execution = Promise.resolve().then(() => execute(docker, args, { signal: controller.signal })).then(
            value => { executionSettled = true; return value; },
            error => { executionSettled = true; throw error; }
          );
          if (sampleResources) {
            resourceSampler = (async () => {
              while (!resourceSamplingStopped) {
                try {
                  const containerId = (await fs.readFile(cidfile, 'utf8')).trim();
                  if (CONTAINER_ID_PATTERN.test(containerId)) {
                    const statsController = new AbortController();
                    const statsTimer = setTimeout(() => statsController.abort(), 2000);
                    let stats;
                    try {
                      stats = await execute(docker, ['stats', '--no-stream', '--format',
                        '{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}', containerId], { signal: statsController.signal });
                    } finally {
                      clearTimeout(statsTimer);
                    }
                    if (stats && stats.code === 0) {
                      const parsed = parseDockerStats(stats.stdout);
                      if (parsed) resourceSamples.push(parsed);
                    }
                  }
                } catch {}
                if (!resourceSamplingStopped) await new Promise(resolve => setTimeout(resolve, resourceSampleIntervalMs));
              }
            })();
          }
          const aborted = new Promise(resolve => {
            if (controller.signal.aborted) {
              resolve({ code: abortReason === 'cancelled' ? 130 : 124, signal: 'SIGTERM', stdout: '', stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout' });
              return;
            }
            controller.signal.addEventListener('abort', () => resolve({
              code: abortReason === 'cancelled' ? 130 : 124,
              signal: 'SIGTERM',
              stdout: '',
              stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout'
            }), { once: true });
          });
          result = await Promise.race([execution, aborted]);
        } catch (error) {
          if (!controller.signal.aborted) {
            resourceSamplingStopped = true;
            await resourceSampler;
            throw error;
          }
          result = { code: abortReason === 'cancelled' ? 130 : 124, signal: 'SIGTERM', stdout: '', stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout' };
        } finally {
          clearTimeout(timer);
          if (externalSignal) externalSignal.removeEventListener('abort', abortFromCaller);
        }
        resourceSamplingStopped = true;
        await resourceSampler;
        const resourceMetrics = sampleResources ? summarizeResourceSamples(resourceSamples) : null;
        const interrupted = abortReason !== null;
        if (interrupted && execution) {
          await Promise.race([
            execution.then(() => undefined, () => undefined),
            new Promise(resolve => setTimeout(resolve, 2000))
          ]);
        }
        const cleanup = interrupted
          ? await removeTimedOutContainer({ docker, cidfile, containerName, executionSettled, execute })
          : 'docker-auto-remove';
        return Object.freeze({
          schema: 'heavenzfire.microsandbox-result.v1',
          isolation: 'docker-container-network-disabled-readonly-staged-workspace',
          image,
          profile,
          workspaceBytes: checked.bytes,
          exitCode: result.code,
          signal: result.signal || null,
          passed: result.code === 0 && cleanup !== 'unconfirmed',
          cleanup,
          resourceMetrics,
          stdout: String(result.stdout || '').slice(0, MAX_OUTPUT_BYTES),
          stderr: String(result.stderr || '').slice(0, MAX_OUTPUT_BYTES)
        });
      } finally {
        await fs.rm(stageRoot, { recursive: true, force: true });
      }
    }
  });
}

module.exports = {
  MAX_WORKSPACE_BYTES,
  MAX_OUTPUT_BYTES,
  validateImage,
  validateRelativePaths,
  inspectWorkspace,
  stageWorkspace,
  buildDockerArgs,
  runProcess,
  parseDockerBytes,
  parseDockerStats,
  summarizeResourceSamples,
  createMicroSandbox
};

      : 'id=' + target;
    const listed = await run(['ps', '--all', '--filter', filter, '--format', '{{.ID}}']);
    if (!listed || listed.code !== 0) return 'unconfirmed';
    const ids = String(listed.stdout || '').trim().split(/\\r?\\n/).filter(Boolean);
    if (ids.length === 0) return executionSettled ? 'absent' : 'unconfirmed';
    if (ids.length !== 1 || !CONTAINER_ID_PATTERN.test(ids[0])) return 'unconfirmed';
    const retry = await run(['rm', '--force', ids[0]]);
    return retry && retry.code === 0 ? 'removed' : 'unconfirmed';
  } catch {
    return 'unconfirmed';
  } finally {
    clearTimeout(timer);
  }
}

function parseDockerBytes(value) {
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*(B|kB|MB|GB|TB|KiB|MiB|GiB|TiB)\s*$/i.exec(String(value));
  if (!match) return null;
  const units = { b: 1, kb: 1000, mb: 1000 ** 2, gb: 1000 ** 3, tb: 1000 ** 4,
    kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };
  return Math.round(Number(match[1]) * units[match[2].toLowerCase()]);
}

function parseDockerStats(output) {
  const line = String(output || '').trim().split(/\r?\n/).pop();
  const match = /^([0-9]+(?:\.[0-9]+)?)%\|([^|]+)\|([0-9]+(?:\.[0-9]+)?)%$/.exec(line || '');
  if (!match) return null;
  const memory = /^\s*(.*?)\s*\/\s*(.*?)\s*$/.exec(match[2]);
  if (!memory) return null;
  const memoryUsedBytes = parseDockerBytes(memory[1]);
  const memoryLimitBytes = parseDockerBytes(memory[2]);
  if (memoryUsedBytes === null || memoryLimitBytes === null || memoryLimitBytes <= 0) return null;
  return Object.freeze({
    cpuPercent: Number(match[1]),
    memoryUsedBytes,
    memoryLimitBytes,
    memoryPercent: Number(match[3])
  });
}

function summarizeResourceSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return Object.freeze({ status: 'unavailable', sampleCount: 0 });
  }
  return Object.freeze({
    status: 'measured',
    sampleCount: samples.length,
    peakCpuPercent: Math.max(...samples.map(sample => sample.cpuPercent)),
    peakMemoryBytes: Math.max(...samples.map(sample => sample.memoryUsedBytes)),
    memoryLimitBytes: Math.max(...samples.map(sample => sample.memoryLimitBytes)),
    peakMemoryPercent: Math.max(...samples.map(sample => sample.memoryPercent))
  });
}

function createMicroSandbox(options = {}) {
  const image = validateImage(options.image || process.env.HF_MICROSANDBOX_IMAGE || '');
  const docker = options.docker || 'docker';
  const execute = options.execute || runProcess;
  return Object.freeze({
    async run({ workspace, profile, paths, inputPath, timeoutMs = 120000, signal: externalSignal, sampleResources = false, resourceSampleIntervalMs = 200 }) {
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 600000) {
        throw new RangeError('timeoutMs must be 1000..600000');
      }
      if (typeof sampleResources !== 'boolean') throw new TypeError('sampleResources must be boolean');
      if (!Number.isInteger(resourceSampleIntervalMs) || resourceSampleIntervalMs < 100 || resourceSampleIntervalMs > 5000) throw new RangeError('resourceSampleIntervalMs must be 100..5000');
      if (externalSignal !== undefined && (!externalSignal || typeof externalSignal.addEventListener !== 'function' || typeof externalSignal.aborted !== 'boolean')) {
        throw new TypeError('sandbox abort signal invalid');
      }
      const stageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-microsandbox-'));
      const staged = path.join(stageRoot, 'workspace');
      const cidfile = path.join(stageRoot, 'container.id');
      try {
        const checked = await stageWorkspace(workspace, staged);
        const args = buildDockerArgs({ image, workspace: checked.stagedPath, profile, paths, inputPath, cidfile });
        const controller = new AbortController();
        let abortReason = null;
        const abortFromCaller = () => {
          abortReason = 'cancelled';
          controller.abort();
        };
        if (externalSignal) {
          if (externalSignal.aborted) abortFromCaller();
          else externalSignal.addEventListener('abort', abortFromCaller, { once: true });
        }
        const timer = setTimeout(() => {
          if (!controller.signal.aborted) {
            abortReason = 'timeout';
            controller.abort();
          }
        }, timeoutMs);
        let result;
        let execution;
        let resourceSamplingStopped = false;
        const resourceSamples = [];
        let resourceSampler = Promise.resolve();
        try {
          execution = Promise.resolve().then(() => execute(docker, args, { signal: controller.signal }));
          if (sampleResources) {
            resourceSampler = (async () => {
              while (!resourceSamplingStopped) {
                try {
                  const containerId = (await fs.readFile(cidfile, 'utf8')).trim();
                  if (CONTAINER_ID_PATTERN.test(containerId)) {
                    const statsController = new AbortController();
                    const statsTimer = setTimeout(() => statsController.abort(), 2000);
                    let stats;
                    try {
                      stats = await execute(docker, ['stats', '--no-stream', '--format',
                        '{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}', containerId], { signal: statsController.signal });
                    } finally {
                      clearTimeout(statsTimer);
                    }
                    if (stats && stats.code === 0) {
                      const parsed = parseDockerStats(stats.stdout);
                      if (parsed) resourceSamples.push(parsed);
                    }
                  }
                } catch {}
                if (!resourceSamplingStopped) await new Promise(resolve => setTimeout(resolve, resourceSampleIntervalMs));
              }
            })();
          }
          const aborted = new Promise(resolve => {
            if (controller.signal.aborted) {
              resolve({ code: abortReason === 'cancelled' ? 130 : 124, signal: 'SIGTERM', stdout: '', stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout' });
              return;
            }
            controller.signal.addEventListener('abort', () => resolve({
              code: abortReason === 'cancelled' ? 130 : 124,
              signal: 'SIGTERM',
              stdout: '',
              stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout'
            }), { once: true });
          });
          result = await Promise.race([execution, aborted]);
        } catch (error) {
          if (!controller.signal.aborted) {
            resourceSamplingStopped = true;
            await resourceSampler;
            throw error;
          }
          result = { code: abortReason === 'cancelled' ? 130 : 124, signal: 'SIGTERM', stdout: '', stderr: abortReason === 'cancelled' ? 'sandbox_cancelled' : 'sandbox_timeout' };
        } finally {
          clearTimeout(timer);
          if (externalSignal) externalSignal.removeEventListener('abort', abortFromCaller);
        }
        resourceSamplingStopped = true;
        await resourceSampler;
        const resourceMetrics = sampleResources ? summarizeResourceSamples(resourceSamples) : null;
        const interrupted = abortReason !== null;
        if (interrupted && execution) {
          await Promise.race([
            execution.then(() => undefined, () => undefined),
            new Promise(resolve => setTimeout(resolve, 2000))
          ]);
        }
        const cleanup = interrupted
          ? await removeTimedOutContainer({ docker, cidfile, execute })
          : 'docker-auto-remove';
        return Object.freeze({
          schema: 'heavenzfire.microsandbox-result.v1',
          isolation: 'docker-container-network-disabled-readonly-staged-workspace',
          image,
          profile,
          workspaceBytes: checked.bytes,
          exitCode: result.code,
          signal: result.signal || null,
          passed: result.code === 0 && cleanup !== 'unconfirmed',
          cleanup,
          resourceMetrics,
          stdout: String(result.stdout || '').slice(0, MAX_OUTPUT_BYTES),
          stderr: String(result.stderr || '').slice(0, MAX_OUTPUT_BYTES)
        });
      } finally {
        await fs.rm(stageRoot, { recursive: true, force: true });
      }
    }
  });
}

module.exports = {
  MAX_WORKSPACE_BYTES,
  MAX_OUTPUT_BYTES,
  validateImage,
  validateRelativePaths,
  inspectWorkspace,
  stageWorkspace,
  buildDockerArgs,
  runProcess,
  parseDockerBytes,
  parseDockerStats,
  summarizeResourceSamples,
  createMicroSandbox
};
