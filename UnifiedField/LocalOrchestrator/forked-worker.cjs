'use strict';

let stopping = false;
let active = null;
const workerId = process.env.HF_DOT_WORKER_ID || 'worker-unknown';
const heartbeatMs = Math.max(25, Number(process.env.HF_DOT_HEARTBEAT_MS || 250));

function send(message) {
  if (process.connected) { try { process.send({ workerId, pid: process.pid, ...message }); } catch {} }
}

const heartbeat = setInterval(() => {
  if (active) send({ type: 'heartbeat', dotId: active.dotId, leaseToken: active.leaseToken, fencingToken: active.fencingToken });
}, heartbeatMs);
heartbeat.unref();

process.on('message', message => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'stop') {
    stopping = true;
    if (!active) finish();
    return;
  }
  if (message.type !== 'run' || stopping || active) return;
  const job = message.job;
  active = job;
  send({ type: 'started', dotId: job.dotId, leaseToken: job.leaseToken, fencingToken: job.fencingToken, startedAt: Date.now() });
  const delay = Math.max(0, Math.min(2000, Number(job.delayMs) || 0));
  setTimeout(() => {
    if (!active || active.leaseToken !== job.leaseToken) return;
    const result = { dotId: job.dotId, value: job.value, checksum: `${job.dotId}:${String(job.value)}` };
    send({ type: 'result', dotId: job.dotId, leaseToken: job.leaseToken, fencingToken: job.fencingToken, result, finishedAt: Date.now() });
    active = null;
    send({ type: 'idle' });
    if (stopping) finish();
  }, delay);
});

function finish() {
  clearInterval(heartbeat);
  try { process.disconnect(); } catch {}
  setImmediate(() => process.exit(0));
}

send({ type: 'ready' });
