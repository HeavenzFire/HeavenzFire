'use strict';
const crypto = require('node:crypto');
const { URL } = require('node:url');
const base = new URL(process.env.HF_DOTS_URL || 'http://127.0.0.1:18799');
if (base.protocol !== 'http:' || !['127.0.0.1','::1','localhost'].includes(base.hostname)) throw new Error('Dots console task client only permits loopback HTTP');
const token = process.env.HF_DOTS_TOKEN;
if (typeof token !== 'string' || token.length < 32) throw new Error('HF_DOTS_TOKEN must contain at least 32 characters');
async function main(argv) {
  const tabId = Number(argv[0]);
  const originText = argv[1];
  const durationMs = Number(argv[2] || 30000);
  const maxEvents = Number(argv[3] || 20);
  if (!Number.isSafeInteger(tabId) || tabId < 0) throw new Error('Usage: node dots-console-task.cjs <tabId> <origin> [durationMs=30000] [maxEvents=20]');
  let origin;
  try { origin = new URL(originText); } catch { throw new Error('origin must be an exact HTTP(S) origin'); }
  if (!['http:','https:'].includes(origin.protocol) || origin.username || origin.password || origin.origin !== originText) throw new Error('origin must be a canonical credential-free HTTP(S) origin');
  if (!Number.isSafeInteger(durationMs) || durationMs < 1000 || durationMs > 120000) throw new Error('durationMs must be 1000..120000');
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || maxEvents > 50) throw new Error('maxEvents must be 1..50');
  const now = Date.now();
  const task = {
    title: 'Owner-authorized browser console capture for ' + origin.origin,
    type: 'browser_console',
    maxRetries: 0,
    input: {
      consoleAccess: {
        schema: 'heavenzfire.browser.console-access.v1',
        capability: 'console.read',
        operations: ['console.read'],
        tabId,
        origin: origin.origin,
        issuedAt: now,
        expiresAt: now + durationMs,
        durationMs,
        maxEvents
      }
    },
    idempotencyKey: crypto.randomUUID()
  };
  const response = await fetch(new URL('/v1/tasks', base), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(task)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.task) throw new Error(body.message || body.error || 'Dots task creation failed');
  process.stdout.write(JSON.stringify({ taskId: body.task.id, status: body.task.status, type: body.task.type, tabId, origin: origin.origin, expiresAt: task.input.consoleAccess.expiresAt, maxRetries: 0, next: 'Owner must sign: node dots-owner.cjs approve ' + body.task.id + ' "Authorize console.read for this tab and origin"' }) + '\n');
}
main(process.argv.slice(2)).catch(error => { process.stderr.write(String(error.message || error) + '\n'); process.exitCode = 1; });
