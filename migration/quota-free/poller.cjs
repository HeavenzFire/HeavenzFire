#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isAllowedUrl } = require('./egress-policy.cjs');

const DEFAULT_TARGETS = [
  { id: 'unified-field', base: 'http://127.0.0.1:8765', route: '/health' },
  { id: 'peerlink', base: 'http://127.0.0.1:18990', route: '/health' },
  { id: 'orchestrator', base: 'http://127.0.0.1:18797', route: '/health' },
  { id: 'ollama', base: 'http://127.0.0.1:11434', route: '/api/tags' }
];

async function probe(target, fetchImpl = globalThis.fetch, timeoutMs = 2500) {
  const url = new URL(target.route, target.base).toString();
  if (!isAllowedUrl(url)) throw new Error(`egress policy denied target: ${url}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: controller.signal });
    return {
      id: target.id,
      url,
      ok: response.ok,
      status: response.status,
      elapsedMs: Date.now() - started
    };
  } catch (error) {
    return { id: target.id, url, ok: false, error: error.name === 'AbortError' ? 'timeout' : String(error.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

function ledgerPath() {
  const root = process.env.LOCALAPPDATA || path.join(process.env.HOME || '.', '.local', 'share');
  return path.join(root, 'HeavenzFire', 'BlackSwan', 'state', 'migration-events.jsonl');
}

async function run(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const targets = options.targets || DEFAULT_TARGETS;
  const results = [];
  for (const target of targets) results.push(await probe(target, fetchImpl, options.timeoutMs || 2500));
  const report = { schemaVersion: 1, runtime: 'BLACK SWAN', observedAt: new Date().toISOString(), mode: 'read-only-local-health', results };
  if (options.writeLedger !== false) {
    const destination = options.ledgerFile || ledgerPath();
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const ledgerModule = require('../../UnifiedField/FieldCore/evidence-ledger.cjs');
    ledgerModule.appendEvidence(destination, {
      taskId: 'q1-migration-health-sweep',
      kind: 'local_health_sweep',
      summary: JSON.stringify({ results: results.map(({ id, ok, status, error }) => ({ id, ok, status, error })) }),
      actor: 'black-swan-poller'
    });
  }
  return report;
}

if (require.main === module) {
  run().then((report) => {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    process.exitCode = report.results.every((result) => result.ok) ? 0 : 1;
  }).catch((error) => {
    process.stderr.write(String(error.stack || error) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { DEFAULT_TARGETS, probe, run };
