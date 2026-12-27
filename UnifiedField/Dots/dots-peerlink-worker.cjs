'use strict';

function createDotsPeerLinkWorker(options = {}) {
  const core = options.core;
  const workerId = options.workerId || 'dots-peerlink-local';
  const inferenceLedger = options.inferenceLedger || (options.inferenceLedgerPath
    ? require('./dots-inference-ledger.cjs').createDotsInferenceLedger({ filePath: options.inferenceLedgerPath })
    : null);
  const peerLinkUrl = options.peerLinkUrl || process.env.HF_PEERLINK_URL || 'http://127.0.0.1:18990';
  const peerLinkToken = options.peerLinkToken || process.env.HF_PEERLINK_TOKEN;
  const pollIntervalMs = Math.max(100, Math.min(Number(options.pollIntervalMs || 1000), 10000));
  const timeoutMs = Math.max(1000, Math.min(Number(options.timeoutMs || 240000), 240000));
  const heartbeatIntervalMs = Math.max(1, Math.min(Number(options.heartbeatIntervalMs || 15000), 60000));
  const leaseDurationMs = Math.max(1000, Math.min(Number(options.leaseDurationMs || 300000), 300000));
  if (!core) throw new Error('Dots Core instance is required');
  if (typeof core.heartbeatTask !== 'function') throw new Error('Dots Core lease heartbeat is required');
  if (heartbeatIntervalMs >= leaseDurationMs) throw new Error('Dots lease heartbeat interval must be shorter than lease duration');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(workerId)) throw new Error('Dots worker ID is invalid');
  if (typeof peerLinkToken !== 'string' || peerLinkToken.length < 32) throw new Error('HF_PEERLINK_TOKEN must contain at least 32 characters');
  const invoke = options.invokePeerLinkRuntime || require('../PeerLink/peerlink-client.cjs').invokePeerLinkRuntime;
  if (typeof invoke !== 'function') throw new Error('PeerLink runtime adapter must be a function');

  async function runOnce() {
    const task = core.claimNext(workerId, ['inference']);
    if (!task) return { status: 'idle' };
    let heartbeatCount = 0;
    let heartbeatFailure = null;
    let heartbeatInFlight = Promise.resolve();
    let heartbeatTimer = null;
    const stopHeartbeat = async () => {
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
      await heartbeatInFlight;
    };
    const startHeartbeat = () => {
      const sendHeartbeat = async () => {
        if (heartbeatFailure) return;
        try {
          const renewed = core.heartbeatTask(task.id, workerId, task.leaseGeneration, leaseDurationMs);
          if (!renewed || renewed.id !== task.id || renewed.status !== 'leased' ||
              renewed.workerId !== workerId || renewed.leaseGeneration !== task.leaseGeneration) {
            throw new Error('dots_lease_heartbeat_unverified');
          }
          heartbeatCount += 1;
        } catch (error) {
          heartbeatFailure = new Error('dots_lease_heartbeat_failed:' + String(error && error.message || error).slice(0, 300));
        }
      };
      heartbeatTimer = setInterval(() => {
        heartbeatInFlight = heartbeatInFlight.then(sendHeartbeat);
      }, heartbeatIntervalMs);
      if (heartbeatTimer && typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
    };
    try {
      const input = task.input || {};
      if (!input.agent || typeof input.agent.id !== 'string' || typeof input.agent.objective !== 'string' ||
          typeof input.goal !== 'string' || !input.goal.trim()) {
        throw new Error('inference task requires agent.id, agent.objective, and a non-empty goal');
      }
      startHeartbeat();
      const firstStarted = process.hrtime.bigint();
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
        taskId: 'dots-' + task.id,
        idempotencyKey: 'dots-inference:' + task.id
      });
      await stopHeartbeat();
      if (heartbeatFailure) throw heartbeatFailure;
      if (!result || result.state !== 'completed' || typeof result.output !== 'string' || !result.output.trim()) {
        throw new Error('peerlink_invalid_result');
      }
      const firstPrompt = typeof input.prompt === 'string' ? input.prompt : String(input.goal);
      const firstLatencyMs = Number(process.hrtime.bigint() - firstStarted) / 1e6;
      if (inferenceLedger) {
        inferenceLedger.append({
          workerId,
          model: result.model || input.model || 'unknown',
          phase: 'initial',
          taskId: task.id,
          prompt: firstPrompt,
          response: result.output,
          latencyMs: firstLatencyMs
        });
      }

      const refineStarted = process.hrtime.bigint();
      const refinePrompt = [
        'Critique the following draft for omissions, unsupported claims, and unsafe assumptions.',
        'Return a concise refined result with only the improved answer.',
        'Draft:',
        result.output
      ].join('\n');
      const refined = await invoke({
        agent: input.agent,
        goal: input.goal,
        model: typeof input.model === 'string' ? input.model : undefined,
        peerLinkUrl,
        peerLinkToken,
        prompt: refinePrompt,
        systemPrompt: 'Perform one bounded self-critique and refinement. Do not execute tools or claim external evidence.',
        maxTokens: input.maxTokens,
        temperature: input.temperature,
        timeoutMs,
        taskId: 'dots-' + task.id + ':refine',
        idempotencyKey: 'dots-inference:' + task.id + ':refine'
      });
      if (!refined || refined.state !== 'completed' || typeof refined.output !== 'string' || !refined.output.trim()) {
        throw new Error('peerlink_refinement_invalid');
      }
      const refineLatencyMs = Number(process.hrtime.bigint() - refineStarted) / 1e6;
      if (inferenceLedger) {
        inferenceLedger.append({
          workerId,
          model: refined.model || result.model || input.model || 'unknown',
          phase: 'refinement',
          taskId: task.id,
          prompt: refinePrompt,
          response: refined.output,
          latencyMs: refineLatencyMs
        });
      }
      const completed = core.completeTask(task.id, workerId, task.leaseGeneration, {
        provider: 'peerlink',
        state: result.state,
        output: refined.output,
        model: refined.model || result.model,
        peerId: result.peerId || null,
        initialOutput: result.output,
        refinementPeerId: refined.peerId || null,
        inferencePhases: ['initial', 'refinement'],
        leaseHeartbeats: heartbeatCount
      });
      return { status: 'completed', taskId: task.id, result: completed.result, leaseHeartbeats: heartbeatCount };
    } catch (error) {
      await stopHeartbeat();
      const message = String(error.code || error.message || 'peerlink_worker_failed').slice(0, 500);
      try {
        core.failTask(task.id, workerId, task.leaseGeneration, message);
        return { status: 'failed', taskId: task.id, error: message, leaseHeartbeats: heartbeatCount };
      } catch (leaseError) {
        return { status: 'lease_lost', taskId: task.id, error: String(leaseError.code || leaseError.message || 'lease_lost').slice(0, 200), leaseHeartbeats: heartbeatCount };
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
      await runOnce();
      if (!signal?.aborted) await wait(pollIntervalMs, signal);
    }
    return { status: 'stopped' };
  }

  return Object.freeze({ runOnce, run, workerId });
}

module.exports = { createDotsPeerLinkWorker };
