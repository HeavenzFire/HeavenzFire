'use strict';
const path = require('node:path');
const { verifyLedger } = require('./evidence-ledger.cjs');

const AZRAEL_BASE = 'http://127.0.0.1:18842';
const RESILIENCE_LEDGER = path.join(__dirname, 'data', 'events.jsonl');

async function inspectAzrael(options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Number.isInteger(options.timeoutMs) ? Math.min(Math.max(options.timeoutMs, 100), 5000) : 1500;
  const request = async (route) => {
    const response = await fetchImpl(AZRAEL_BASE + route, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error('azrael_http_' + response.status);
    return response.json();
  };
  try {
    const [health, ledger, registry] = await Promise.all([
      request('/health'), request('/api/ledger/verify'), request('/api/registry')
    ]);
    const records = Array.isArray(registry.records) ? registry.records : [];
    const boundaryValid = !!(health.boundary && health.boundary.exec === 'DENIED' &&
      health.boundary.network === 'DENIED' && health.boundary.externalPresenceClaims === false);
    const chainConsistent = !!(health.ledger && health.ledger.valid === true &&
      ledger.valid === true && health.ledger.checked === ledger.checked &&
      health.ledger.head === ledger.head);
    const ready = health.mode === 'contained-simulation' && health.registryCount === 144 &&
      health.containedCount === 144 && records.length === 144 && boundaryValid && chainConsistent;
    const localLedger = verifyLedger(RESILIENCE_LEDGER);
    return {
      ok: ready,
      integration: 'AZRAEL CF-001 / Public-Interest Resilience',
      mode: 'read-only-observation',
      status: ready ? 'healthy' : 'degraded',
      source: { url: AZRAEL_BASE, loopbackOnly: true, externalNetworkUsed: false },
      registry: { total: records.length, contained: health.containedCount, groups: { goetia: records.filter(x => x.group === 'Goetia').length, shemHaMephorash: records.filter(x => x.group === 'Shem HaMephorash').length } },
      azraelLedger: { valid: ledger.valid === true, entries: ledger.checked, headHash: ledger.head || null, consistentWithHealth: chainConsistent },
      resilienceEvidenceLedger: { valid: localLedger.valid, entries: localLedger.entries, headHash: localLedger.headHash || null },
      boundary: { exec: health.boundary && health.boundary.exec || 'UNKNOWN', network: health.boundary && health.boundary.network || 'UNKNOWN', externalPresenceClaims: health.boundary && health.boundary.externalPresenceClaims === true },
      linkage: 'Read-only status and integrity observation. No AZRAEL events are imported or represented as independently sourced public-interest evidence.',
      limitations: ['Local SHA-256 chain is not externally signed or timestamp-anchored.', 'The resilience ledger is checked independently; no automatic cross-ledger attestation is created.']
    };
  } catch (error) {
    let localLedger;
    try { localLedger = verifyLedger(RESILIENCE_LEDGER); } catch { localLedger = { valid: false, entries: 0, reason: 'verification_error' }; }
    return {
      ok: false, integration: 'AZRAEL CF-001 / Public-Interest Resilience',
      mode: 'read-only-observation', status: 'unavailable',
      source: { url: AZRAEL_BASE, loopbackOnly: true, externalNetworkUsed: false },
      azraelLedger: { valid: false, error: String(error.message || error).slice(0, 120) },
      resilienceEvidenceLedger: { valid: localLedger.valid, entries: localLedger.entries, headHash: localLedger.headHash || null },
      linkage: 'No data imported; unavailable source is not treated as evidence.',
      limitations: ['AZRAEL endpoint could not be verified.']
    };
  }
}
module.exports = { inspectAzrael, AZRAEL_BASE };
