/**
 * Ψ Unified Creative Agent — dependency-free orchestration core.
 *
 * This is a policy/scheduler core, not an HTTP server. Mount it only behind the
 * authenticated, loopback-only broker described in README.md. Adapters must
 * implement completion using event-driven provider events (e.g. ComfyUI WS).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OPS = Object.freeze({
  'text-to-image': { adapter: 'image', units: 1, maxBytes: 16 * 1024 * 1024 },
  'image-to-image': { adapter: 'image', units: 1, maxBytes: 16 * 1024 * 1024 },
  'text-to-animation': { adapter: 'video', units: 4, maxBytes: 128 * 1024 * 1024 },
  'image-to-video': { adapter: 'video', units: 4, maxBytes: 128 * 1024 * 1024 },
  'comfy-workflow': { adapter: 'comfy-workflow', units: 2, maxBytes: 128 * 1024 * 1024 }
});

const nowIso = () => new Date().toISOString();
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function safeId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(value)) {
    throw new TypeError('Invalid idempotency key');
  }
  return value;
}

export class CreativeAgent {
  #root;
  #receipts;
  #assets;
  #adapters;
  #quota;
  #limits;
  #measure;
  #allowedWorkflows;
  #queue = [];
  #jobs = new Map();
  #idempotency = new Map();
  #active = null;
  #draining = false;
  #stateFile;
  #persistChain = Promise.resolve();

  constructor({ storageRoot, adapters, measureResources, quota = {}, limits = {}, allowedWorkflows = [] }) {
    if (!storageRoot || !adapters || typeof measureResources !== 'function') {
      throw new TypeError('storageRoot, adapters and measureResources are required');
    }
    this.#root = path.resolve(storageRoot);
    this.#stateFile = path.join(this.#root, 'agent-state.json');
    this.#assets = path.join(this.#root, 'assets');
    this.#receipts = path.join(this.#root, 'receipts');
    this.#adapters = new Map(Object.entries(adapters));
    this.#measure = measureResources;
    this.#allowedWorkflows = new Set(allowedWorkflows);
    this.#quota = {
      dailyUnits: quota.dailyUnits ?? 12,
      maxQueuedPerUser: quota.maxQueuedPerUser ?? 2
    };
    this.#limits = {
      minFreeRamBytes: limits.minFreeRamBytes ?? 1.25 * 1024 ** 3,
      minFreeVramBytes: limits.minFreeVramBytes ?? 512 * 1024 ** 2,
      maxPromptChars: limits.maxPromptChars ?? 8192
    };
  }

  async initialize() {
    await mkdir(this.#assets, { recursive: true });
    await mkdir(this.#receipts, { recursive: true });
    this.#root = await realpath(this.#root);
    this.#stateFile = path.join(this.#root, 'agent-state.json');
    this.#assets = await realpath(this.#assets);
    this.#receipts = await realpath(this.#receipts);
    try {
      let raw;
      try {
        raw = await readFile(this.#stateFile, 'utf8');
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
        const backup = this.#stateFile + '.bak';
        raw = await readFile(backup, 'utf8');
        await rename(backup, this.#stateFile);
      }
      const saved = JSON.parse(raw);
      for (const job of saved.jobs ?? []) {
        if (!job || typeof job.id !== 'string' || typeof job.userId !== 'string') continue;
        job.durable = true;
        this.#jobs.set(job.id, job);
        this.#idempotency.set(job.userId + ':' + job.idempotencyKey, job.id);
        if (['queued', 'running'].includes(job.status)) {
          job.durable = false;
          job.status = 'failed';
          job.error = 'Interrupted by agent restart; not automatically replayed.';
          job.completedAt = nowIso();
          job.updatedAt = job.completedAt;
          await this.#writeFailureReceipt(job);
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new Error('Persisted agent state is invalid; refusing startup');
    }
    await this.#persistState();
    return this.capabilities();
  }

  capabilities() {
    return {
      agent: 'psi-unified-creative-agent',
      version: 1,
      operations: Object.keys(OPS),
      adapters: [...this.#adapters.keys()],
      concurrency: 1,
      queueDepth: this.#queue.length,
      activeJob: this.#active,
      quota: { ...this.#quota },
      limits: { ...this.#limits }
    };
  }

  listJobs({ userId } = {}) {
    return [...this.#jobs.values()]
      .filter(job => !userId || job.userId === userId)
      .map(({ userId: _private, durable, ...job }) => structuredClone({ ...job, status: durable === false ? 'committing' : job.status }));
  }

  getJob(jobId, userId) {
    const job = this.#jobs.get(jobId);
    if (!job || (userId && job.userId !== userId)) return null;
    const { userId: _private, durable, ...visible } = job;
    if (durable === false) visible.status = 'committing';
    return structuredClone(visible);
  }

  async submit({ userId, operation, prompt = '', parameters = {}, idempotencyKey }) {
    if (typeof userId !== 'string' || userId.length < 1 || userId.length > 256) {
      throw new TypeError('Authenticated userId required');
    }
    const policy = OPS[operation];
    if (!policy) throw new TypeError('Operation is not allowlisted');
    if (typeof prompt !== 'string' || prompt.length > this.#limits.maxPromptChars) {
      throw new TypeError('Prompt exceeds configured limit');
    }
    if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
      throw new TypeError('parameters must be an object');
    }
    const key = safeId(idempotencyKey);
    const idem = userId + ':' + key;
    if (this.#idempotency.has(idem)) return this.getJob(this.#idempotency.get(idem), userId);

    this.#validateParameters(operation, parameters);
    const resource = await this.#measure();
    if (!resource || resource.freeRamBytes < this.#limits.minFreeRamBytes ||
        resource.freeVramBytes < this.#limits.minFreeVramBytes) {
      const error = new Error('Resource admission gate closed');
      error.code = 'RESOURCE_GATE_CLOSED';
      error.resources = resource ?? null;
      throw error;
    }

    const userJobs = [...this.#jobs.values()].filter(j => j.userId === userId);
    const queued = userJobs.filter(j => ['queued', 'running'].includes(j.status)).length;
    if (queued >= this.#quota.maxQueuedPerUser) {
      const error = new Error('Per-user concurrency quota exceeded');
      error.code = 'USER_QUEUE_QUOTA';
      throw error;
    }
    const day = nowIso().slice(0, 10);
    const spent = userJobs.filter(j => j.createdAt.slice(0, 10) === day &&
      ['queued', 'running', 'completed', 'failed'].includes(j.status))
      .reduce((sum, j) => sum + j.quotaUnits, 0);
    if (spent + policy.units > this.#quota.dailyUnits) {
      const error = new Error('Daily generation quota exceeded');
      error.code = 'DAILY_QUOTA';
      throw error;
    }

    const job = {
      id: randomUUID(), userId, operation, adapter: policy.adapter,
      status: 'queued', quotaUnits: policy.units, createdAt: nowIso(),
      updatedAt: nowIso(), prompt, parameters: structuredClone(parameters),
      idempotencyKey: key, error: null, receiptId: null, durable: false
    };
    this.#jobs.set(job.id, job);
    this.#idempotency.set(idem, job.id);
    this.#queue.push(job.id);
    await this.#persistState();
    job.durable = true;
    queueMicrotask(() => this.#drain());
    return this.getJob(job.id, userId);
  }

  #validateParameters(operation, parameters) {
    const common = new Set(['width', 'height', 'steps', 'seed', 'negativePrompt', 'sourceAssetId']);
    const video = new Set(['frames', 'fps']);
    const workflow = new Set(['workflowId']);
    const allowed = new Set([...common, ...(operation.includes('animation') || operation === 'image-to-video' ? video : [])]);
    if (operation === 'comfy-workflow') {
      allowed.add('workflowId');
      if (typeof parameters.workflowId !== 'string' || !this.#allowedWorkflows.has(parameters.workflowId)) {
        throw new TypeError('Workflow is not in the server-side allowlist');
      }
    }
    for (const key of Object.keys(parameters)) {
      if (!allowed.has(key)) throw new TypeError('Parameter is not allowlisted: ' + key);
    }
    for (const key of ['width', 'height']) {
      if (parameters[key] !== undefined && ![256, 320, 384].includes(parameters[key])) {
        throw new TypeError('Unsupported ' + key);
      }
    }
    if (parameters.frames !== undefined && ![4, 6, 8].includes(parameters.frames)) throw new TypeError('Unsupported frames');
    if (parameters.fps !== undefined && ![4, 6, 8].includes(parameters.fps)) throw new TypeError('Unsupported fps');
    if (parameters.steps !== undefined && (!Number.isInteger(parameters.steps) || parameters.steps < 4 || parameters.steps > 12)) {
      throw new TypeError('Unsupported steps');
    }
    if (parameters.seed !== undefined && (!Number.isSafeInteger(parameters.seed) || parameters.seed < 0)) {
      throw new TypeError('Invalid seed');
    }
    if (parameters.negativePrompt !== undefined &&
        (typeof parameters.negativePrompt !== 'string' || parameters.negativePrompt.length > 2048)) {
      throw new TypeError('Invalid negativePrompt');
    }
    if (parameters.sourceAssetId !== undefined &&
        (typeof parameters.sourceAssetId !== 'string' || !/^[0-9a-f-]{36}$/i.test(parameters.sourceAssetId))) {
      throw new TypeError('Invalid sourceAssetId');
    }
    if (Buffer.byteLength(JSON.stringify(parameters), 'utf8') > 16 * 1024) {
      throw new TypeError('Parameter payload exceeds 16 KiB');
    }
  }

  async #drain() {
    if (this.#draining) return;
    this.#draining = true;
    try {
      while (this.#queue.length) {
        const id = this.#queue.shift();
        const job = this.#jobs.get(id);
        if (!job || job.status !== 'queued') continue;
        this.#active = id;
        job.durable = false;
        job.status = 'running';
        job.startedAt = nowIso();
        job.updatedAt = job.startedAt;
        try {
          await this.#persistState();
          job.durable = true;
          const adapter = this.#adapters.get(job.adapter);
          if (!adapter || typeof adapter.execute !== 'function') {
            throw new Error('Required adapter is not installed');
          }
          // The adapter promise must settle from provider events, not polling.
          const result = await adapter.execute({
            jobId: job.id, operation: job.operation,
            prompt: job.prompt, parameters: structuredClone(job.parameters)
          });
          const receipt = await this.#commitOutput(job, result, adapter.backend ?? job.adapter);
          job.durable = false;
          job.status = 'completed';
          job.receiptId = receipt.id;
          job.completedAt = nowIso();
        } catch (error) {
          job.error = String(error?.message ?? error).slice(0, 2048);
          // Publish terminal state only after the failure receipt is durable.
          await this.#writeFailureReceipt(job).catch(() => {});
          job.status = 'failed';
          job.completedAt = nowIso();
        } finally {
          job.updatedAt = nowIso();
          this.#active = null;
          job.durable = false;
          await this.#persistState();
          job.durable = true;
        }
      }
    } finally {
      this.#draining = false;
      if (this.#queue.length) queueMicrotask(() => this.#drain());
    }
  }

  async #commitOutput(job, result, backend) {
    if (!result || typeof result.outputPath !== 'string' ||
        typeof result.mediaType !== 'string') {
      throw new Error('Adapter returned an invalid output descriptor');
    }
    const outputPath = await realpath(result.outputPath);
    if (!outputPath.startsWith(this.#assets + path.sep)) {
      throw new Error('Adapter output is outside the suite asset directory');
    }
    const info = await stat(outputPath);
    const maxBytes = OPS[job.operation].maxBytes;
    if (!info.isFile() || info.size < 1 || info.size > maxBytes) {
      throw new Error('Output file failed size/type admission');
    }
    const bytes = await readFile(outputPath);
    const digest = sha256(bytes);
    const receipt = {
      schema: 'heavenzfire.creative.receipt.v1',
      id: randomUUID(), createdAt: nowIso(), status: 'completed',
      engine: {
        adapter: job.adapter, backend,
        ...(typeof result.model === 'string' ? { model: result.model } : {}),
        ...(typeof result.workflowId === 'string' ? { workflowId: result.workflowId } : {}),
        ...(typeof result.workflowSha256 === 'string' && /^[a-f0-9]{64}$/.test(result.workflowSha256)
          ? { workflowSha256: result.workflowSha256 } : {})
      },
      operation: job.operation, prompt: job.prompt,
      parameters: job.parameters,
      job: {
        jobId: job.id, startedAt: job.startedAt, completedAt: nowIso(),
        ...(typeof result.providerPromptId === 'string' ? { providerPromptId: result.providerPromptId } : {})
      },
      output: {
        assetId: randomUUID(), filename: path.basename(outputPath),
        mediaType: result.mediaType, bytes: bytes.length, sha256: digest
      }
    };
    await this.#atomicJson(path.join(this.#receipts, receipt.id + '.json'), receipt);
    return receipt;
  }

  async #writeFailureReceipt(job) {
    const receipt = {
      schema: 'heavenzfire.creative.receipt.v1',
      id: randomUUID(), createdAt: nowIso(), status: 'failed',
      engine: { adapter: job.adapter, backend: job.adapter },
      operation: job.operation, prompt: job.prompt,
      parameters: job.parameters, job: { jobId: job.id },
      error: job.error
    };
    await this.#atomicJson(path.join(this.#receipts, receipt.id + '.json'), receipt);
    job.receiptId = receipt.id;
  }

  #persistState() {
    const snapshot = JSON.stringify({
      schema: 'heavenzfire.creative.agent-state.v1',
      savedAt: nowIso(),
      jobs: [...this.#jobs.values()].map(({ durable, ...job }) => job)
    }, null, 2) + '\n';
    this.#persistChain = this.#persistChain.then(async () => {
      const temp = this.#stateFile + '.' + randomUUID() + '.tmp';
      await writeFile(temp, snapshot, { flag: 'wx' });
      try {
        await rename(temp, this.#stateFile);
      } catch (error) {
        if (!['EPERM', 'EEXIST', 'ENOTEMPTY'].includes(error?.code)) throw error;
        const backup = this.#stateFile + '.bak';
        await unlink(backup).catch(() => {});
        let hadPrevious = false;
        try { await rename(this.#stateFile, backup); hadPrevious = true; }
        catch (moveError) { if (moveError?.code !== 'ENOENT') throw moveError; }
        try {
          await rename(temp, this.#stateFile);
          if (hadPrevious) await unlink(backup).catch(() => {});
        } catch (replaceError) {
          if (hadPrevious) await rename(backup, this.#stateFile).catch(() => {});
          throw replaceError;
        }
      }
    });
    return this.#persistChain;
  }

  async #atomicJson(destination, value) {
    const temp = destination + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    await rename(temp, destination);
  }

  async readReceipt(receiptId) {
    if (typeof receiptId !== 'string' || !/^[0-9a-f-]{36}$/i.test(receiptId)) return null;
    try {
      return JSON.parse(await readFile(path.join(this.#receipts, receiptId + '.json'), 'utf8'));
    } catch { return null; }
  }
}

export const creativeOperations = Object.freeze({ ...OPS });
