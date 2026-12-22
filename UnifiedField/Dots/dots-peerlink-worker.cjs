'use strict';

function createDotsPeerLinkWorker(options = {}) {
  const core = options.core;
  const workerId = options.workerId || 'dots-peerlink-local';
  const peerLinkUrl = options.peerLinkUrl || process.env.HF_PEERLINK_URL || 'http://127.0.0.1:18990';
  const peerLinkToken = options.peerLinkToken || process.env.HF_PEERLINK_TOKEN;
  const pollIntervalMs = Math.max(100, Math.min(Number(options.pollIntervalMs || 1000), 10000));
  const timeoutMs = Math.max(1000, Math.min(Number(options.timeoutMs || 240000), 240000));
  if (!core) throw new Error('Dots Core instance is required');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(workerId)) throw new Error('Dots worker ID is invalid');
  if (typeof peerLinkToken !== 'string' || peerLinkToken.length < 32) throw new Error('HF_PEERLINK_TOKEN must contain at least 32 characters');
  const invoke = options.invokePeerLinkRuntime || require('../PeerLink/peerlink-client.cjs').invokePeerLinkRuntime;
  if (typeof invoke !== 'function') throw new Error('PeerLink runtime adapter must be a function');

  async function runOnce(options = {}) {
    const signal = options.signal;
    if (signal?.aborted) return { status: 'stopped' };
    const task = core.claimNext(workerId, ['inference']);
    if (!task) return { status: 'idle' };
    try {
      const input = task.input || {};
      if (!input.agent || typeof input.agent.id !== 'string' || typeof input.agent.objective !== 'string' ||
          typeof input.goal !== 'string' || !input.goal.trim()) {
        throw new Error('inference task requires agent.id, agent.objective, and a non-empty goal');
      }
      const result = await invoke({
        agent: input.agent,
        goal: input.goal,
        model: typeof input.model === 'string' ? input.model : undefined,
        peerLinkUrl,
        peerLinkToken,
        prompt: typeof input.prompt === 'string' ? input.prompt : undefined,
        systemPrompt: typeof input.systemPrompt === 'string' ? input.systemPrompt : undefined,
        maxTokens: input.maxTokens,
        temperature: input.temperature,
        timeoutMs,
        signal,
        taskId: 'dots-' + task.id,
        idempotencyKey: 'dots-inference:' + task.id
      });
      if (signal?.aborted) throw Object.assign(new Error('peerlink_cancelled'), { code: 'peerlink_cancelled' });
      if (!result || result.state !== 'completed' || typeof result.output !== 'string' || !result.output.trim()) {
        throw new Error('peerlink_invalid_result');
      }
      const completed = core.completeTask(task.id, workerId, task.leaseGeneration, {
        provider: 'peerlink',
        state: result.state,
        output: result.output,
        model: result.model,
        peerId: result.peerId || null
      });
      return { status: 'completed', taskId: task.id, result: completed.result };
    } catch (error) {
      const cancelled = signal?.aborted || error.code === 'peerlink_cancelled' || error.name === 'AbortError';
      const message = String(error.code || error.message || 'peerlink_worker_failed').slice(0, 500);
      try {
        if (cancelled) {
          core.cancelTask(task.id, workerId, task.leaseGeneration);
          return { status: 'cancelled', taskId: task.id, error: 'peerlink_cancelled' };
        }
        core.failTask(task.id, workerId, task.leaseGeneration, message);
        return { status: 'failed', taskId: task.id, error: message };
      } catch (leaseError) {
        return { status: 'lease_lost', taskId: task.id, error: String(leaseError.code || leaseError.message || 'lease_lost').slice(0, 200) };
      }
    }
  }

  function wait(ms, signal) {
    return new Promise(resolve => {
      if (signal?.aborted) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      }
      signal?.addEventListener('abort', done, { once: true });
      if (signal?.aborted) done();
    });
  }

  async function run(options = {}) {
    const signal = options.signal;
    while (!signal?.aborted) {
      await runOnce({ signal });
      if (!signal?.aborted) await wait(pollIntervalMs, signal);
    }
    return { status: 'stopped' };
  }

  return Object.freeze({ runOnce, run, workerId });
}

module.exports = { createDotsPeerLinkWorker };
